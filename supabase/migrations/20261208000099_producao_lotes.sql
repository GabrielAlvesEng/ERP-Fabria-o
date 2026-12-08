-- Decisão 152 (08/12/2026): lotes nas peças de produção e laser tubo separado do laser chapa.
-- Gabriel: "criar um lote primeiro, por exemplo 'lote 1', nele eu adiciono as peças de laser chapa, laser tubo, dobra,
-- usinagem, fecha o pacote do lote 1 e envia para produção"; "Separar laser chapa de laser tubo"; peça sem arquivo não faz sentido.
-- Regras: peça nova só entra em lote aberto; o lote é enviado inteiro (todas as peças internas com arquivo) e depois não recebe
-- peças novas (cria-se outro lote). Laser tubo usa a mesma permissão do laser (mesma página, aba Tubo).

-- Setor laser_tubo.
alter table public.prod_pecas drop constraint prod_pecas_setor_check;
alter table public.prod_pecas add constraint prod_pecas_setor_check check (setor in ('laser', 'laser_tubo', 'dobra', 'usinagem'));

-- Permissão do módulo de cada setor (laser_tubo → laser).
create or replace function public.prod_modulo(p_setor text) returns text
language sql immutable set search_path = public as $$
  select case when p_setor = 'laser_tubo' then 'laser' else p_setor end;
$$;
create or replace function public.prod_pode_ler(p_setor text) returns boolean
language sql stable security definer set search_path = public as $$
  select tem_permissao('engenharia', 'ler') or tem_permissao(prod_modulo(p_setor), 'ler');
$$;

-- Lotes.
create table public.prod_lotes (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id),
  numero integer not null,
  nome text not null check (length(trim(nome)) between 1 and 60),
  status text not null default 'aberto' check (status in ('aberto', 'enviado')),
  observacoes text not null default '',
  enviado_em timestamptz,
  enviado_por uuid references public.usuarios(id),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  excluido_em timestamptz,
  unique (projeto_id, numero)
);
create trigger prod_lotes_atualizado before update on public.prod_lotes for each row execute function tocar_atualizado_em();
create trigger prod_lotes_auditoria after insert or update on public.prod_lotes for each row execute function registrar_auditoria();
alter table public.prod_lotes enable row level security;
create policy prod_lotes_ler on public.prod_lotes for select to authenticated
  using (tem_permissao('engenharia', 'ler') or tem_permissao('laser', 'ler') or tem_permissao('dobra', 'ler') or tem_permissao('usinagem', 'ler'));
grant select on public.prod_lotes to authenticated;

alter table public.prod_pecas add column lote_id uuid references public.prod_lotes(id);
create index prod_pecas_lote_idx on public.prod_pecas (lote_id) where excluido_em is null;

-- Proteção: lote obrigatório e aberto na criação; lote não muda; peça só é excluída em rascunho ou devolvida.
create or replace function public.prod_pecas_proteger() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('erp.rpc', true), 'off') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'rascunho' or new.feito <> 0 or new.destino <> 'interno' or new.requisicao_id is not null or new.revisao <> 0 or new.arquivo_caminho is not null then
      raise exception 'A peça nasce em rascunho, sem arquivo (use o envio de arquivo).';
    end if;
    if not exists (select 1 from prod_lotes l where l.id = new.lote_id and l.projeto_id = new.projeto_id and l.status = 'aberto' and l.excluido_em is null) then
      raise exception 'Escolha um lote aberto deste projeto para adicionar peças.';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status or new.feito is distinct from old.feito or new.destino is distinct from old.destino
     or new.requisicao_id is distinct from old.requisicao_id or new.requisicao_item_id is distinct from old.requisicao_item_id
     or new.revisao is distinct from old.revisao or new.arquivo_caminho is distinct from old.arquivo_caminho
     or new.revisado is distinct from old.revisado or new.liberada_em is distinct from old.liberada_em
     or new.projeto_id is distinct from old.projeto_id or new.setor is distinct from old.setor or new.lote_id is distinct from old.lote_id then
    raise exception 'Use os botões da tela para mudar a situação da peça.';
  end if;
  if old.destino = 'terceiro' and new.excluido_em is null then raise exception 'Peça terceirizada não pode ser alterada.'; end if;
  if new.excluido_em is not null and old.excluido_em is null and old.status not in ('rascunho', 'devolvida') then
    raise exception 'Só dá para excluir peça que ainda não foi para a produção (ou que foi devolvida).';
  end if;
  return new;
end $$;

create or replace function public.prod_criar_lote(p_projeto uuid, p_nome text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_num integer; v_id uuid;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from projetos where id = p_projeto) then raise exception 'Projeto não encontrado.'; end if;
  perform pg_advisory_xact_lock(hashtext('prod_lote:' || p_projeto::text));
  select coalesce(max(numero), 0) + 1 into v_num from prod_lotes where projeto_id = p_projeto;
  insert into prod_lotes (projeto_id, numero, nome) values (p_projeto, v_num, coalesce(nullif(trim(p_nome), ''), 'Lote ' || v_num))
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.prod_renomear_lote(p_lote uuid, p_nome text, p_observacoes text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_nome, ''))) = 0 then raise exception 'Dê um nome ao lote.'; end if;
  update prod_lotes set nome = trim(p_nome), observacoes = coalesce(p_observacoes, observacoes) where id = p_lote and excluido_em is null;
  if not found then raise exception 'Lote não encontrado.'; end if;
end $$;

-- Lote aberto e sem peças pode ser excluído (exclusão lógica).
create or replace function public.prod_excluir_lote(p_lote uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  if exists (select 1 from prod_pecas where lote_id = p_lote and excluido_em is null) then raise exception 'Exclua as peças do lote antes.'; end if;
  update prod_lotes set excluido_em = now() where id = p_lote and status = 'aberto' and excluido_em is null;
  if not found then raise exception 'Só dá para excluir lote aberto.'; end if;
end $$;

-- Fechar e enviar o lote: todas as peças internas em rascunho vão para a fila dos setores. Exige arquivo em todas.
create or replace function public.prod_enviar_lote(p_lote uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare l prod_lotes; v_sem text; n integer := 0; p prod_pecas;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão para enviar o lote.'; end if;
  select * into l from prod_lotes where id = p_lote and excluido_em is null for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if l.status <> 'aberto' then raise exception 'Este lote já foi enviado.'; end if;
  select string_agg(codigo, ', ' order by codigo) into v_sem from prod_pecas
   where lote_id = l.id and excluido_em is null and destino = 'interno' and arquivo_caminho is null;
  if v_sem is not null then raise exception 'Peça(s) sem arquivo: %.', v_sem; end if;
  if not exists (select 1 from prod_pecas where lote_id = l.id and excluido_em is null) then raise exception 'O lote está vazio.'; end if;
  for p in select * from prod_pecas where lote_id = l.id and excluido_em is null and destino = 'interno' and status = 'rascunho' for update loop
    perform set_config('erp.rpc', 'on', true);
    update prod_pecas set status = 'liberada', liberada_em = now(), liberada_por = auth.uid() where id = p.id;
    perform set_config('erp.rpc', 'off', true);
    insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'liberada', 'Liberada para fabricação interna (' || l.nome || ')');
    n := n + 1;
  end loop;
  update prod_lotes set status = 'enviado', enviado_em = now(), enviado_por = auth.uid() where id = l.id;
  return n;
end $$;

-- Liberar avulso agora só serve para devolver à fila uma peça devolvida (de lote já enviado).
create or replace function public.prod_liberar(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare p prod_pecas; n integer := 0;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão para liberar peças.'; end if;
  for p in select * from prod_pecas where id = any(p_ids) and excluido_em is null for update loop
    if p.status <> 'devolvida' or p.destino <> 'interno' then continue; end if;
    if p.arquivo_caminho is null then raise exception 'A peça % está sem arquivo.', p.codigo; end if;
    perform set_config('erp.rpc', 'on', true);
    update prod_pecas set status = 'liberada', devolvida_motivo = '' where id = p.id;
    perform set_config('erp.rpc', 'off', true);
    insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'liberada', 'Liberada de novo depois da devolução');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Terceirizar: igual à decisão 149, com o rótulo do laser tubo.
create or replace function public.prod_terceirizar(p_ids uuid[], p_observacoes text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare g record; p prod_pecas; v_req uuid; v_itens jsonb; v_ids uuid[]; v_item uuid; n integer := 0; k integer; v_rotulo text; v_sem text;
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão para terceirizar peças.'; end if;
  for g in select distinct projeto_id, setor from prod_pecas
            where id = any(p_ids) and excluido_em is null and destino = 'interno' and status in ('rascunho', 'liberada', 'devolvida') loop
    v_rotulo := case g.setor when 'laser' then 'Corte a laser (chapa)' when 'laser_tubo' then 'Corte a laser (tubo)' when 'dobra' then 'Dobra' else 'Usinagem' end;
    select array_agg(x.id order by x.codigo, x.id),
           jsonb_agg(jsonb_build_object('grupo', 'Serviços', 'unidade', 'un',
             'descricao', v_rotulo || ' ' || x.codigo || coalesce(' ' || nullif(trim(concat_ws(' ', nullif(x.material, ''), nullif(x.espessura, ''))), ''), ''),
             'quantidade', greatest(x.quantidade - x.feito, 1),
             'observacoes', concat_ws(' · ', nullif(x.descricao, ''), 'Arquivo: ' || x.arquivo_nome, nullif(x.observacoes, ''))) order by x.codigo, x.id)
      into v_ids, v_itens
      from prod_pecas x
     where x.id = any(p_ids) and x.projeto_id = g.projeto_id and x.setor = g.setor and x.excluido_em is null
       and x.destino = 'interno' and x.status in ('rascunho', 'liberada', 'devolvida');
    select codigo into v_sem from prod_pecas where id = any(v_ids) and arquivo_caminho is null limit 1;
    if v_sem is not null then raise exception 'A peça % está sem arquivo.', v_sem; end if;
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

-- Operador: permissão pelo módulo do setor (laser_tubo → laser).
create or replace function public.prod_apontar(p_peca uuid, p_quantidade numeric) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas; v_total numeric;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not tem_permissao(prod_modulo(p.setor), 'editar') then raise exception 'Sem permissão para marcar peças deste setor.'; end if;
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
    case when v_total >= p.quantidade then 'Concluída' else 'Feito ' || num_br(v_total) || ' de ' || num_br(p.quantidade) end);
end $$;

create or replace function public.prod_reabrir(p_peca uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not (tem_permissao(prod_modulo(p.setor), 'editar') or tem_permissao('engenharia', 'editar')) then raise exception 'Sem permissão.'; end if;
  if p.destino <> 'interno' or p.status not in ('liberada', 'concluida') or p.feito = 0 then raise exception 'Nada para desfazer.'; end if;
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set feito = 0, status = 'liberada', concluida_em = null where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'reaberta', 'Marcação desfeita: voltou para a fila');
end $$;

create or replace function public.prod_devolver(p_peca uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not tem_permissao(prod_modulo(p.setor), 'editar') then raise exception 'Sem permissão.'; end if;
  if p.status <> 'liberada' or p.destino <> 'interno' then raise exception 'A peça não está na fila.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set status = 'devolvida', devolvida_motivo = trim(p_motivo) where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, descricao) values (p.id, 'devolvida', 'Devolvida para a Engenharia: ' || trim(p_motivo));
end $$;

-- Lista com o lote.
drop function public.prod_pecas_listar(text, uuid);
create function public.prod_pecas_listar(p_setor text default null, p_projeto uuid default null)
returns table (id uuid, projeto_id uuid, projeto_codigo text, projeto_titulo text, cliente text, setor text, codigo text, descricao text,
  material text, espessura text, forma text, quantidade numeric, feito numeric, prioridade text, necessario_em date, observacoes text,
  arquivo_caminho text, arquivo_nome text, revisao integer, status text, destino text, revisado boolean, devolvida_motivo text,
  requisicao_id uuid, compras_status text, liberada_em timestamptz, concluida_em timestamptz, criado_em timestamptz,
  lote_id uuid, lote_nome text, lote_numero integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.projeto_id, pr.codigo, pr.titulo, coalesce(e.nome_fantasia, e.razao_social, ''), p.setor, p.codigo, p.descricao,
    p.material, p.espessura, p.forma, p.quantidade, p.feito, p.prioridade, p.necessario_em, p.observacoes,
    p.arquivo_caminho, p.arquivo_nome, p.revisao, p.status, p.destino, p.revisado, p.devolvida_motivo,
    p.requisicao_id, i.status, p.liberada_em, p.concluida_em, p.criado_em, p.lote_id, coalesce(l.nome, ''), l.numero
  from prod_pecas p
  join projetos pr on pr.id = p.projeto_id
  left join empresas e on e.id = pr.empresa_id
  left join prod_lotes l on l.id = p.lote_id
  left join compras_requisicao_itens i on i.id = p.requisicao_item_id
  where p.excluido_em is null and (p_setor is null or p.setor = p_setor) and (p_projeto is null or p.projeto_id = p_projeto)
    and prod_pode_ler(p.setor)
    and (p_projeto is not null or p.status <> 'rascunho')
  order by pr.codigo, l.numero nulls first, p.codigo;
$$;

-- STEP para o laser tubo.
update storage.buckets
set allowed_mime_types = array_cat(allowed_mime_types, array['model/step', 'application/step'])
where id = 'engenharia' and not ('model/step' = any(allowed_mime_types));

revoke execute on function public.prod_criar_lote(uuid, text), public.prod_renomear_lote(uuid, text, text), public.prod_excluir_lote(uuid),
  public.prod_enviar_lote(uuid), public.prod_pecas_listar(text, uuid), public.prod_modulo(text) from public, anon;
grant execute on function public.prod_criar_lote(uuid, text), public.prod_renomear_lote(uuid, text, text), public.prod_excluir_lote(uuid),
  public.prod_enviar_lote(uuid), public.prod_pecas_listar(text, uuid), public.prod_modulo(text) to authenticated;
