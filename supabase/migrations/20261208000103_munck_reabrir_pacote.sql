-- Decisão 158 (08/12/2026, pedido do Gabriel): reabrir um pacote do munck já fechado, por exemplo quando o cliente
-- pediu mais serviço e quer tudo junto. Só sem NF pedida ou emitida (cancele a NF no Financeiro antes).
-- O faturamento avulso do À receber fica cancelado com o motivo (nada é apagado) e os apontamentos voltam a ficar abertos.

alter table public.munck_pacotes add column reaberto_em timestamptz;
alter table public.munck_pacotes add column reaberto_por uuid references public.usuarios(id);
alter table public.munck_pacotes add column reaberto_motivo text not null default '';

create or replace function public.munck_reabrir_pacote(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p munck_pacotes; r fin_receber;
begin
  if not munck_pode_fechar() then raise exception 'Só Gabriel, Pedro, Caio e Fabiano reabrem o pacote do munck.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  select * into p from munck_pacotes where id = p_id for update;
  if not found or p.reaberto_em is not null then raise exception 'Pacote não encontrado ou já reaberto.'; end if;
  if p.receber_id is not null then
    select * into r from fin_receber where id = p.receber_id for update;
    if exists (select 1 from fin_notas n where n.receber_id = r.id and n.status <> 'cancelada') then
      raise exception 'Este pacote já tem NF pedida ou emitida. Cancele a NF no Financeiro antes de reabrir.';
    end if;
    if r.status = 'concluido' then raise exception 'Este pacote já foi pago.'; end if;
    if r.status <> 'cancelado' then
      update fin_receber set status = 'cancelado', cancelado_motivo = 'Pacote do munck reaberto: ' || trim(p_motivo) where id = r.id;
      insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
      values (r.id, 'cancelado', 'Pacote do munck reaberto: ' || trim(p_motivo), jsonb_build_object('pacote_id', p.id));
    end if;
  end if;
  update munck_pacotes set reaberto_em = now(), reaberto_por = auth.uid(), reaberto_motivo = trim(p_motivo) where id = p.id;
  update munck_apontamentos set status = 'aberto', pacote_id = null where pacote_id = p.id and status = 'fechado';
end $$;

-- Lista: pacote reaberto aparece como "Reaberto".
create or replace function public.munck_pacotes_listar()
returns table (id uuid, empresa_id uuid, cliente_nome text, horas numeric, valor_hora numeric, extras numeric, extras_descricao text,
  valor_total numeric, criado_em timestamptz, criado_por_nome text, receber_id uuid, situacao text, apontamentos integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.munck_cliente_id, p.cliente_nome, p.horas, p.valor_hora, p.extras, p.extras_descricao, p.valor_total, p.criado_em, u.nome, p.receber_id,
    case when p.reaberto_em is not null then 'Reaberto'
         when r.status = 'cancelado' then 'Cancelado no Financeiro'
         when r.status = 'concluido' then 'Pago'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'emitida') then 'NF emitida'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'solicitada') then 'NF pedida ao escritório'
         else 'Aguardando NF' end,
    (select count(*)::integer from munck_apontamentos a where a.pacote_id = p.id)
  from munck_pacotes p
  left join fin_receber r on r.id = p.receber_id
  left join usuarios u on u.id = p.criado_por
  where munck_pode_fechar() or tem_permissao('financeiro', 'ler')
  order by p.criado_em desc;
$$;

revoke execute on function public.munck_reabrir_pacote(uuid, text) from public, anon;
grant execute on function public.munck_reabrir_pacote(uuid, text) to authenticated;
