-- Decisão 149 (08/12/2026): páginas Laser, Dobra e Usinagem (docs/PLANEJAMENTO_MUNCK_LASER_DOBRA.md).
-- A Engenharia cadastra as peças de produção do projeto em três listas independentes (laser, dobra, usinagem), com o
-- arquivo (DXF/IGES no laser, PDF na dobra e na usinagem), e libera para a fabricação interna ou terceiriza (vira
-- solicitação de serviço em Compras). O operador baixa o arquivo, marca o que fez (pode ser parcial) ou devolve
-- para a Engenharia com o motivo. As listas não dependem uma da outra (Gabriel, 08/12: "deixar tudo independente").
-- Nada é apagado: peça excluída fica com excluido_em; arquivos antigos ficam em prod_peca_arquivos.

insert into public.permissoes (modulo, acao) values
  ('laser','ler'), ('laser','editar'), ('dobra','ler'), ('dobra','editar'), ('usinagem','ler'), ('usinagem','editar')
on conflict do nothing;

create table public.prod_pecas (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id),
  setor text not null check (setor in ('laser', 'dobra', 'usinagem')),
  codigo text not null check (length(trim(codigo)) between 1 and 120),
  descricao text not null default '',
  material text not null default '',
  espessura text not null default '',
  forma text not null default '' check (forma in ('', 'chapa', 'tubo', 'perfil', 'barra')),
  quantidade numeric(12,3) not null default 1 check (quantidade > 0),
  feito numeric(12,3) not null default 0 check (feito >= 0),
  prioridade text not null default 'normal' check (prioridade in ('normal', 'urgente')),
  necessario_em date,
  observacoes text not null default '',
  arquivo_caminho text,
  arquivo_nome text not null default '',
  revisao integer not null default 0,
  -- rascunho (Engenharia preparando) → liberada → concluida; devolvida = operador devolveu para a Engenharia.
  status text not null default 'rascunho' check (status in ('rascunho', 'liberada', 'concluida', 'devolvida')),
  destino text not null default 'interno' check (destino in ('interno', 'terceiro')),
  revisado boolean not null default false,       -- arquivo trocado depois de liberada (aviso ao operador)
  devolvida_motivo text not null default '',
  requisicao_id uuid references public.compras_requisicoes(id),
  requisicao_item_id uuid references public.compras_requisicao_itens(id),
  liberada_em timestamptz,
  liberada_por uuid references public.usuarios(id),
  concluida_em timestamptz,
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  excluido_em timestamptz
);
create index prod_pecas_fila_idx on public.prod_pecas (setor, status) where excluido_em is null;
create index prod_pecas_projeto_idx on public.prod_pecas (projeto_id) where excluido_em is null;

create table public.prod_peca_arquivos (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references public.prod_pecas(id),
  revisao integer not null,
  caminho text not null,
  nome text not null default '',
  enviado_por uuid default auth.uid() references public.usuarios(id),
  enviado_em timestamptz not null default now()
);

create table public.prod_peca_eventos (
  id uuid primary key default gen_random_uuid(),
  peca_id uuid not null references public.prod_pecas(id),
  tipo text not null,
  quantidade numeric(12,3),
  descricao text not null default '',
  usuario_id uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);
create index prod_peca_eventos_peca_idx on public.prod_peca_eventos (peca_id);

create trigger prod_pecas_atualizado before update on public.prod_pecas for each row execute function tocar_atualizado_em();
create trigger prod_pecas_auditoria after insert or update on public.prod_pecas for each row execute function registrar_auditoria();

-- Quem pode ver as peças de um setor: a Engenharia ou quem tem o módulo do setor.
create or replace function public.prod_pode_ler(p_setor text) returns boolean
language sql stable security definer set search_path = public as $$
  select tem_permissao('engenharia', 'ler') or tem_permissao(p_setor, 'ler');
$$;

-- Situação, quantidade feita e destino só mudam pelas funções abaixo (a Engenharia edita os dados da peça direto).
create or replace function public.prod_pecas_proteger() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('erp.rpc', true), 'off') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'rascunho' or new.feito <> 0 or new.destino <> 'interno' or new.requisicao_id is not null or new.revisao <> 0 or new.arquivo_caminho is not null then
      raise exception 'A peça nasce em rascunho, sem arquivo (use o envio de arquivo).';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status or new.feito is distinct from old.feito or new.destino is distinct from old.destino
     or new.requisicao_id is distinct from old.requisicao_id or new.requisicao_item_id is distinct from old.requisicao_item_id
     or new.revisao is distinct from old.revisao or new.arquivo_caminho is distinct from old.arquivo_caminho
     or new.revisado is distinct from old.revisado or new.liberada_em is distinct from old.liberada_em
     or new.projeto_id is distinct from old.projeto_id or new.setor is distinct from old.setor then
    raise exception 'Use os botões da tela para mudar a situação da peça.';
  end if;
  -- Peça liberada para terceiro já foi para Compras: não muda mais.
  if old.destino = 'terceiro' and new.excluido_em is null then raise exception 'Peça terceirizada não pode ser alterada.'; end if;
  return new;
end $$;
create trigger prod_pecas_proteger before insert or update on public.prod_pecas for each row execute function prod_pecas_proteger();

alter table public.prod_pecas enable row level security;
alter table public.prod_peca_arquivos enable row level security;
alter table public.prod_peca_eventos enable row level security;
create policy prod_pecas_ler on public.prod_pecas for select to authenticated using (prod_pode_ler(setor));
create policy prod_pecas_criar on public.prod_pecas for insert to authenticated with check (tem_permissao('engenharia', 'editar'));
create policy prod_pecas_editar on public.prod_pecas for update to authenticated using (tem_permissao('engenharia', 'editar')) with check (tem_permissao('engenharia', 'editar'));
create policy prod_arquivos_ler on public.prod_peca_arquivos for select to authenticated
  using (exists (select 1 from prod_pecas p where p.id = peca_id and prod_pode_ler(p.setor)));
create policy prod_eventos_ler on public.prod_peca_eventos for select to authenticated
  using (exists (select 1 from prod_pecas p where p.id = peca_id and prod_pode_ler(p.setor)));
grant select, insert, update on public.prod_pecas to authenticated;
grant select on public.prod_peca_arquivos, public.prod_peca_eventos to authenticated;

-- Arquivos ficam no bucket 'engenharia', na pasta producao/<id da peça>/ (Compras já abre arquivos desse bucket).
create policy producao_ler on storage.objects for select to authenticated
  using (bucket_id = 'engenharia' and (storage.foldername(name))[1] = 'producao'
    and exists (select 1 from prod_pecas p where p.id::text = (storage.foldername(name))[2] and prod_pode_ler(p.setor)));
create policy producao_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'engenharia' and (storage.foldername(name))[1] = 'producao' and tem_permissao('engenharia', 'editar')
    and exists (select 1 from prod_pecas p where p.id::text = (storage.foldername(name))[2] and p.excluido_em is null and p.destino = 'interno'));

-- Arquivo novo (ou trocado) da peça. Se a peça já estava liberada ou pronta, volta para a fila como "Revisado".
create or replace function public.prod_registrar_arquivo(p_peca uuid, p_caminho text, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if p.destino = 'terceiro' then raise exception 'Peça terceirizada: o arquivo já foi para Compras.'; end if;
  if split_part(p_caminho, '/', 1) <> 'producao' or split_part(p_caminho, '/', 2) <> p.id::text then raise exception 'Caminho inválido.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'engenharia' and name = p_caminho) then raise exception 'Arquivo não encontrado.'; end if;
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set arquivo_caminho = p_caminho, arquivo_nome = coalesce(p_nome, ''), revisao = p.revisao + 1,
    revisado = p.status in ('liberada', 'concluida', 'devolvida') and p.arquivo_caminho is not null,
    status = case when p.status in ('concluida', 'devolvida') then 'liberada' else p.status end,
    feito = case when p.status = 'concluida' then 0 else p.feito end,
    concluida_em = case when p.status = 'concluida' then null else p.concluida_em end
  where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_arquivos (peca_id, revisao, caminho, nome) values (p.id, p.revisao + 1, p_caminho, coalesce(p_nome, ''));
  insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'arquivo',
    case when p.arquivo_caminho is null then 'Arquivo enviado: ' else 'Arquivo trocado (revisão ' || (p.revisao + 1) || '): ' end || coalesce(p_nome, ''));
end $$;

-- Liberar para a fabricação interna (padrão).
create or replace function public.prod_liberar(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare p prod_pecas; n integer := 0;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão para liberar peças.'; end if;
  for p in select * from prod_pecas where id = any(p_ids) and excluido_em is null for update loop
    if p.status not in ('rascunho', 'devolvida') or p.destino <> 'interno' then continue; end if;
    if p.arquivo_caminho is null then raise exception 'A peça % está sem arquivo.', p.codigo; end if;
    perform set_config('erp.rpc', 'on', true);
    update prod_pecas set status = 'liberada', liberada_em = coalesce(liberada_em, now()), liberada_por = coalesce(liberada_por, auth.uid()), devolvida_motivo = ''
      where id = p.id;
    perform set_config('erp.rpc', 'off', true);
    insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'liberada', 'Liberada para fabricação interna');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Terceirizar: a Engenharia decide (Gabriel, 08/12). Vira uma solicitação de serviço em Compras por projeto e setor,
-- um item por peça, com o arquivo de referência. A peça sai da fila do operador.
create or replace function public.prod_terceirizar(p_ids uuid[], p_observacoes text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare g record; p prod_pecas; v_req uuid; v_itens jsonb; v_ids uuid[]; v_item uuid; n integer := 0; k integer; v_rotulo text;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão para terceirizar peças.'; end if;
  for g in select distinct projeto_id, setor from prod_pecas
            where id = any(p_ids) and excluido_em is null and destino = 'interno' and status in ('rascunho', 'liberada', 'devolvida') loop
    v_rotulo := case g.setor when 'laser' then 'Corte a laser' when 'dobra' then 'Dobra' else 'Usinagem' end;
    select array_agg(x.id order by x.codigo, x.id),
           jsonb_agg(jsonb_build_object('grupo', 'Serviços', 'unidade', 'un',
             'descricao', v_rotulo || ' ' || x.codigo || coalesce(' ' || nullif(trim(concat_ws(' ', nullif(x.material, ''), nullif(x.espessura, ''), nullif(x.forma, ''))), ''), ''),
             'quantidade', greatest(x.quantidade - x.feito, 1),
             'observacoes', concat_ws(' · ', nullif(x.descricao, ''), 'Arquivo: ' || x.arquivo_nome, nullif(x.observacoes, ''))) order by x.codigo, x.id)
      into v_ids, v_itens
      from prod_pecas x
     where x.id = any(p_ids) and x.projeto_id = g.projeto_id and x.setor = g.setor and x.excluido_em is null
       and x.destino = 'interno' and x.status in ('rascunho', 'liberada', 'devolvida');
    select codigo into v_rotulo from prod_pecas where id = any(v_ids) and arquivo_caminho is null limit 1;
    if found then raise exception 'A peça % está sem arquivo.', v_rotulo; end if;
    v_rotulo := case g.setor when 'laser' then 'Corte a laser' when 'dobra' then 'Dobra' else 'Usinagem' end;
    v_req := compras_solicitar('engenharia', jsonb_build_object('projeto_id', g.projeto_id, 'titulo', v_rotulo || ' (terceiro)',
      'setor', 'Engenharia', 'observacoes', coalesce(p_observacoes, '')), v_itens);
    for k in 1 .. array_length(v_ids, 1) loop
      select * into p from prod_pecas where id = v_ids[k] for update;
      select id into v_item from compras_requisicao_itens where requisicao_id = v_req and ordem = k - 1;
      perform set_config('erp.rpc', 'on', true);
      update compras_requisicao_itens set referencia_imagem = p.arquivo_caminho where id = v_item;
      update prod_pecas set destino = 'terceiro', status = 'liberada', requisicao_id = v_req, requisicao_item_id = v_item,
        liberada_em = coalesce(liberada_em, now()), liberada_por = coalesce(liberada_por, auth.uid()), revisado = false
        where id = p.id;
      perform set_config('erp.rpc', 'off', true);
      insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'terceirizada', 'Terceirizada: enviada para Compras orçar');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- Operador marca o que fez (pode ser parte da quantidade).
create or replace function public.prod_apontar(p_peca uuid, p_quantidade numeric) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas; v_total numeric;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not tem_permissao(p.setor, 'editar') then raise exception 'Sem permissão para marcar peças deste setor.'; end if;
  if p.status <> 'liberada' or p.destino <> 'interno' then raise exception 'A peça não está na fila.'; end if;
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Informe a quantidade feita.'; end if;
  v_total := least(p.quantidade, p.feito + p_quantidade);
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set feito = v_total, revisado = false,
    status = case when v_total >= p.quantidade then 'concluida' else 'liberada' end,
    concluida_em = case when v_total >= p.quantidade then now() else null end
  where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, quantidade, descricao) values (p.id, 'feito', v_total - p.feito,
    case when v_total >= p.quantidade then 'Concluída' else 'Feito ' || trim(to_char(v_total, 'FM999999990.###')) || ' de ' || trim(to_char(p.quantidade, 'FM999999990.###')) end);
end $$;

-- Desfazer (marcou errado): volta a quantidade feita para zero e a peça para a fila.
create or replace function public.prod_reabrir(p_peca uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not (tem_permissao(p.setor, 'editar') or tem_permissao('engenharia', 'editar')) then raise exception 'Sem permissão.'; end if;
  if p.destino <> 'interno' or p.status not in ('liberada', 'concluida') or p.feito = 0 then raise exception 'Nada para desfazer.'; end if;
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set feito = 0, status = 'liberada', concluida_em = null where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'reaberta', 'Marcação desfeita: voltou para a fila');
end $$;

-- Operador não consegue fazer: devolve para a Engenharia com o motivo (ela corrige e libera de novo, ou terceiriza).
create or replace function public.prod_devolver(p_peca uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not tem_permissao(p.setor, 'editar') then raise exception 'Sem permissão.'; end if;
  if p.status <> 'liberada' or p.destino <> 'interno' then raise exception 'A peça não está na fila.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set status = 'devolvida', devolvida_motivo = trim(p_motivo) where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'devolvida', 'Devolvida para a Engenharia: ' || trim(p_motivo));
end $$;

-- Lista para as telas (Engenharia e setores), com projeto e a situação do item em Compras (terceiros).
create or replace function public.prod_pecas_listar(p_setor text default null, p_projeto uuid default null)
returns table (id uuid, projeto_id uuid, projeto_codigo text, projeto_titulo text, cliente text, setor text, codigo text, descricao text,
  material text, espessura text, forma text, quantidade numeric, feito numeric, prioridade text, necessario_em date, observacoes text,
  arquivo_caminho text, arquivo_nome text, revisao integer, status text, destino text, revisado boolean, devolvida_motivo text,
  requisicao_id uuid, compras_status text, liberada_em timestamptz, concluida_em timestamptz, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.projeto_id, pr.codigo, pr.titulo, coalesce(e.nome_fantasia, e.razao_social, ''), p.setor, p.codigo, p.descricao,
    p.material, p.espessura, p.forma, p.quantidade, p.feito, p.prioridade, p.necessario_em, p.observacoes,
    p.arquivo_caminho, p.arquivo_nome, p.revisao, p.status, p.destino, p.revisado, p.devolvida_motivo,
    p.requisicao_id, i.status, p.liberada_em, p.concluida_em, p.criado_em
  from prod_pecas p
  join projetos pr on pr.id = p.projeto_id
  left join empresas e on e.id = pr.empresa_id
  left join compras_requisicao_itens i on i.id = p.requisicao_item_id
  where p.excluido_em is null and (p_setor is null or p.setor = p_setor) and (p_projeto is null or p.projeto_id = p_projeto)
    and prod_pode_ler(p.setor)
    and (p_projeto is not null or p.status <> 'rascunho')
  order by pr.codigo, p.codigo;
$$;

revoke execute on function public.prod_registrar_arquivo(uuid, text, text), public.prod_liberar(uuid[]), public.prod_terceirizar(uuid[], text),
  public.prod_apontar(uuid, numeric), public.prod_reabrir(uuid), public.prod_devolver(uuid, text), public.prod_pecas_listar(text, uuid),
  public.prod_pode_ler(text) from public, anon;
grant execute on function public.prod_registrar_arquivo(uuid, text, text), public.prod_liberar(uuid[]), public.prod_terceirizar(uuid[], text),
  public.prod_apontar(uuid, numeric), public.prod_reabrir(uuid), public.prod_devolver(uuid, text), public.prod_pecas_listar(text, uuid),
  public.prod_pode_ler(text) to authenticated;
