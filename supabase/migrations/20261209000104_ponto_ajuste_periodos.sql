-- Ponto: pedido de ajuste tocando no dia (decisão 159, pedido do Gabriel de 08/12).
-- O funcionário escolhe o motivo (esqueci de bater, atestado, obra de campo), informa um ou dois períodos
-- "das … às …" (ou dia inteiro no atestado) e, no atestado, anexa a foto. O RH aprova ou recusa:
-- esqueci/obra lançam as batidas de entrada e saída; atestado vira justificativa do período (abona).

-- Pedido: tipo, períodos e anexo. Pedidos antigos (uma hora só) continuam valendo como "esqueci".
alter table public.ponto_ajustes alter column hora drop not null;
alter table public.ponto_ajustes add column if not exists tipo text not null default 'esqueci' check (tipo in ('esqueci', 'atestado', 'obra'));
alter table public.ponto_ajustes add column if not exists periodos jsonb not null default '[]'::jsonb;
alter table public.ponto_ajustes add column if not exists dia_inteiro boolean not null default false;
alter table public.ponto_ajustes add column if not exists arquivo_caminho text;

-- Justificativa por horas (atestado de parte do dia) e com o anexo.
alter table public.ponto_justificativas drop constraint if exists ponto_justificativas_periodo_check;
alter table public.ponto_justificativas add constraint ponto_justificativas_periodo_check check (periodo in ('dia', 'manha', 'tarde', 'horas'));
alter table public.ponto_justificativas add column if not exists hora_inicio time;
alter table public.ponto_justificativas add column if not exists hora_fim time;
alter table public.ponto_justificativas add column if not exists arquivo_caminho text;
alter table public.ponto_justificativas add column if not exists ajuste_id uuid references public.ponto_ajustes(id);
alter table public.ponto_justificativas add constraint ponto_justificativas_horas check (
  periodo <> 'horas' or (hora_inicio is not null and hora_fim is not null and hora_fim > hora_inicio and inicio = fim));

-- Fotos dos atestados: espaço privado "ponto", pasta {id do funcionário}/. O funcionário envia e vê as suas; o RH vê todas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ponto', 'ponto', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

create policy ponto_arquivos_ler on storage.objects for select to authenticated
  using (bucket_id = 'ponto' and (tem_permissao('rh', 'ler')
    or exists (select 1 from public.funcionarios f where f.id::text = (storage.foldername(name))[1] and f.usuario_id = auth.uid())));
create policy ponto_arquivos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'ponto' and exists (select 1 from public.funcionarios f
    where f.id::text = (storage.foldername(name))[1] and (f.usuario_id = auth.uid() or tem_permissao('rh', 'editar'))));

-- Pedir ajuste (novo formato).
create or replace function public.ponto_pedir_ajuste_periodos(p_dia date, p_tipo text, p_periodos jsonb, p_dia_inteiro boolean, p_motivo text, p_arquivo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare f funcionarios; v uuid; p jsonb; n integer;
begin
  select * into f from funcionarios where usuario_id = auth.uid();
  if f.id is null or not f.bate_ponto then raise exception 'Você não bate ponto.'; end if;
  if p_tipo not in ('esqueci', 'atestado', 'obra') then raise exception 'Escolha o motivo.'; end if;
  if p_dia is null then raise exception 'Informe o dia.'; end if;
  if p_dia > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'Não dá para pedir ajuste de um dia futuro.'; end if;
  if p_dia < (now() at time zone 'America/Sao_Paulo')::date - 62 then raise exception 'Ajustes só até 2 meses atrás. Fale com o RH.'; end if;
  if coalesce(p_dia_inteiro, false) and p_tipo <> 'atestado' then raise exception 'Dia inteiro só vale para atestado.'; end if;
  n := coalesce(jsonb_array_length(case when jsonb_typeof(p_periodos) = 'array' then p_periodos end), 0);
  if not coalesce(p_dia_inteiro, false) then
    if n < 1 or n > 2 then raise exception 'Informe um ou dois períodos (das … às …).'; end if;
    for p in select * from jsonb_array_elements(p_periodos) loop
      if coalesce(p->>'inicio', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or coalesce(p->>'fim', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
        raise exception 'Horário inválido.';
      end if;
      if (p->>'fim') <= (p->>'inicio') then raise exception 'Em cada período, a hora final precisa ser depois da inicial.'; end if;
    end loop;
  end if;
  if p_tipo = 'atestado' then
    if coalesce(p_arquivo, '') = '' then raise exception 'Anexe a foto do atestado.'; end if;
    if split_part(p_arquivo, '/', 1) <> f.id::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'ponto' and o.name = p_arquivo) then
      raise exception 'A foto do atestado não foi encontrada. Envie de novo.';
    end if;
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 and p_tipo = 'esqueci' then raise exception 'Escreva o motivo.'; end if;
  insert into ponto_ajustes (funcionario_id, dia, hora, tipo, periodos, dia_inteiro, motivo, arquivo_caminho)
  values (f.id, p_dia, null, p_tipo, case when coalesce(p_dia_inteiro, false) then '[]'::jsonb else p_periodos end, coalesce(p_dia_inteiro, false),
    coalesce(nullif(trim(p_motivo), ''), case p_tipo when 'atestado' then 'Atestado' when 'obra' then 'Obra de campo' else 'Esqueci de bater' end),
    case when p_tipo = 'atestado' then p_arquivo end)
  returning id into v;
  return v;
end $$;
revoke all on function public.ponto_pedir_ajuste_periodos(date, text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.ponto_pedir_ajuste_periodos(date, text, jsonb, boolean, text, text) to authenticated;

-- Decidir: esqueci/obra lançam as batidas que faltam (uma batida já feita a até 10 min do horário pedido não se repete);
-- atestado vira justificativa do período com o anexo.
create or replace function public.ponto_decidir_ajuste(p_ajuste uuid, p_aprovar boolean, p_resposta text default '') returns void
language plpgsql security definer set search_path = public as $$
declare a ponto_ajustes; p jsonb; h text;
begin
  if not tem_permissao('rh', 'editar') then raise exception 'Só o RH decide ajustes.'; end if;
  select * into a from ponto_ajustes where id = p_ajuste for update;
  if a.id is null then raise exception 'Pedido não encontrado.'; end if;
  if a.situacao <> 'pendente' then raise exception 'Este pedido já foi decidido.'; end if;
  if p_aprovar then
    if a.hora is not null then
      perform ponto_incluir_batida(a.funcionario_id, a.dia, a.hora, 'ajuste', a.motivo, a.id);
    elsif a.tipo = 'atestado' then
      if a.dia_inteiro then
        insert into ponto_justificativas (funcionario_id, inicio, fim, periodo, tipo, observacao, arquivo_caminho, ajuste_id)
        values (a.funcionario_id, a.dia, a.dia, 'dia', 'Atestado médico', a.motivo, a.arquivo_caminho, a.id);
      else
        for p in select * from jsonb_array_elements(a.periodos) loop
          insert into ponto_justificativas (funcionario_id, inicio, fim, periodo, hora_inicio, hora_fim, tipo, observacao, arquivo_caminho, ajuste_id)
          values (a.funcionario_id, a.dia, a.dia, 'horas', (p->>'inicio')::time, (p->>'fim')::time, 'Atestado médico', a.motivo, a.arquivo_caminho, a.id);
        end loop;
      end if;
    else
      for p in select * from jsonb_array_elements(a.periodos) loop
        foreach h in array array[p->>'inicio', p->>'fim'] loop
          if not exists (select 1 from ponto_marcacoes m where m.funcionario_id = a.funcionario_id and m.dia = a.dia and m.desconsiderada_em is null
            and abs(extract(epoch from (m.momento - ((a.dia + h::time) at time zone 'America/Sao_Paulo')))) <= 600) then
            perform ponto_incluir_batida(a.funcionario_id, a.dia, h::time, 'ajuste',
              case a.tipo when 'obra' then 'Obra de campo: ' else '' end || a.motivo, a.id);
          end if;
        end loop;
      end loop;
    end if;
  end if;
  update ponto_ajustes set situacao = case when p_aprovar then 'aprovado' else 'recusado' end, resposta = coalesce(p_resposta, ''),
    decidido_por = auth.uid(), decidido_em = now()
  where id = a.id;
end $$;
