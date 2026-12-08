-- Financeiro → À receber, segunda rodada (decisão 154, docs/PLANEJAMENTO_FINANCEIRO_RECEBER.md seção 9).
-- 1) Material comprado pelo cliente: abate do valor a faturar (o valor aprovado da proposta não muda).
-- 2) Envio da NF ao cliente: como cada cliente quer receber e a pendência "Enviar ao cliente" até marcar enviada.
-- Nada é apagado: material desfeito fica marcado com motivo.

-- ---------- 1) Material do cliente ----------
create table public.fin_materiais_cliente (
  id uuid primary key default gen_random_uuid(),
  receber_id uuid not null references public.fin_receber(id),
  descricao text not null check (length(trim(descricao)) > 0),
  valor numeric(16,2) not null check (valor > 0),
  fornecedor text not null default '',
  referencia text not null default '',            -- nº da NF ou do pedido do fornecedor
  data date,
  arquivo_caminho text,                            -- NF do fornecedor (bucket financeiro, receber/<pedido>/)
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuarios(id),
  desfeito_motivo text not null default ''
);
create index fin_materiais_cliente_idx on public.fin_materiais_cliente (receber_id);

-- Soma do material ativo, guardada no pedido para as contas de saldo.
alter table public.fin_receber add column material_cliente numeric(16,2) not null default 0 check (material_cliente >= 0);

-- Valor que a Fabriaço fatura: aprovado menos o material do cliente.
create or replace function public.fin_valor_faturar(r fin_receber) returns numeric
language sql immutable as $$ select greatest(r.valor_total - r.material_cliente, 0) $$;

create or replace function public.fin_material_lancar(p_receber uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r fin_receber; v_valor numeric := round(nullif(p_dados->>'valor', '')::numeric, 2); v_ja numeric; v_id uuid;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into r from fin_receber where id = p_receber for update;
  if not found or r.status = 'cancelado' then raise exception 'Pedido não encontrado ou cancelado.'; end if;
  if coalesce(trim(p_dados->>'descricao'), '') = '' then raise exception 'Informe a descrição do material.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor do material.'; end if;
  select coalesce(sum(valor_servico), 0) into v_ja from fin_notas where receber_id = r.id and status <> 'cancelada';
  if r.material_cliente + v_valor > r.valor_total - v_ja + 0.005 then
    raise exception 'O material passa do saldo ainda não faturado (R$ %).', reais(greatest(r.valor_total - r.material_cliente - v_ja, 0));
  end if;
  insert into fin_materiais_cliente (receber_id, descricao, valor, fornecedor, referencia, data, arquivo_caminho)
  values (r.id, trim(p_dados->>'descricao'), v_valor, coalesce(trim(p_dados->>'fornecedor'), ''), coalesce(trim(p_dados->>'referencia'), ''),
    nullif(p_dados->>'data', '')::date, nullif(p_dados->>'arquivo_caminho', ''))
  returning id into v_id;
  update fin_receber set material_cliente = material_cliente + v_valor where id = r.id;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  values (r.id, 'material', 'Material do cliente lançado: ' || trim(p_dados->>'descricao') || ' (R$ ' || reais(v_valor) || ')',
    p_dados - 'arquivo_caminho');
  perform fin_receber_sync(r.id);
  return v_id;
end $$;

create or replace function public.fin_material_desfazer(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare m fin_materiais_cliente;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Informe o motivo.'; end if;
  select * into m from fin_materiais_cliente where id = p_id for update;
  if not found or m.desfeito_em is not null then raise exception 'Lançamento não encontrado ou já desfeito.'; end if;
  perform 1 from fin_receber where id = m.receber_id for update;
  update fin_materiais_cliente set desfeito_em = now(), desfeito_por = auth.uid(), desfeito_motivo = trim(p_motivo) where id = p_id;
  update fin_receber set material_cliente = greatest(material_cliente - m.valor, 0) where id = m.receber_id;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  values (m.receber_id, 'material_desfeito', 'Material do cliente desfeito: ' || m.descricao || ' (R$ ' || reais(m.valor) || ')',
    jsonb_build_object('motivo', trim(p_motivo)));
  perform fin_receber_sync(m.receber_id);
end $$;

-- Sync, faturar e o selo de Vendas passam a usar o valor a faturar (aprovado − material).
create or replace function public.fin_receber_sync(p_receber uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r fin_receber; v_total numeric; v_fat numeric; v_liq numeric; v_rec numeric; v_tot_fat boolean; v_tot_rec boolean;
  v_prop propostas; v_para text;
begin
  select * into r from fin_receber where id = p_receber for update;
  if not found or r.status = 'cancelado' then return; end if;
  v_total := fin_valor_faturar(r);
  select coalesce(sum(valor_servico), 0), coalesce(sum(valor_liquido), 0), coalesce(sum(recebido), 0)
    into v_fat, v_liq, v_rec from fin_notas where receber_id = r.id and status = 'emitida';
  v_tot_fat := v_total > 0 and v_fat >= v_total - 0.005;
  v_tot_rec := v_tot_fat and v_rec >= v_liq - 0.005;
  update fin_receber set status = case when v_tot_rec then 'concluido' else 'aberto' end where id = r.id;

  if r.proposta_id is null then return; end if;
  select * into v_prop from propostas where id = r.proposta_id and excluido_em is null;
  if not found or v_prop.status not in ('Aprovado', 'Finalizado', 'Emitido NF', 'Pago') then return; end if;
  v_para := case when v_tot_rec then 'Pago' when v_tot_fat then 'Emitido NF'
                 when v_prop.status in ('Emitido NF', 'Pago') then coalesce(r.vendas_status_antes, 'Aprovado')
                 else v_prop.status end;
  if v_para = v_prop.status then return; end if;
  if v_prop.status in ('Aprovado', 'Finalizado') then
    update fin_receber set vendas_status_antes = v_prop.status where id = r.id;
  end if;
  perform set_config('erp.rpc', 'on', true);
  update propostas set status = v_para where id = v_prop.id;
  perform set_config('erp.rpc', 'off', true);
  perform registrar_evento(v_prop.id, 'status', v_prop.status, v_para, 'Movida pelo Financeiro: '
    || case v_para when 'Pago' then 'tudo recebido.' when 'Emitido NF' then 'pedido 100% faturado.' else 'faturamento ou recebimento reaberto.' end);
end $$;

create or replace function public.fin_faturar(p_receber uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r fin_receber; cf clientes_faturamento; v_id uuid; v_tipo text := coalesce(p_dados->>'tipo', 'nfse');
  v_valor numeric := round((p_dados->>'valor')::numeric, 2); v_ja numeric; v_iss boolean; v_aliq numeric; v_iss_val numeric;
  v_num text; v_ano integer := extract(year from ano_atual_data())::integer; v_total numeric;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão para faturar.'; end if;
  if v_tipo not in ('nfse', 'recibo') then raise exception 'Tipo inválido.'; end if;
  select * into r from fin_receber where id = p_receber for update;
  if not found or r.status = 'cancelado' then raise exception 'Pedido não encontrado ou cancelado.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor a faturar.'; end if;
  v_total := fin_valor_faturar(r);
  select coalesce(sum(valor_servico), 0) into v_ja from fin_notas where receber_id = r.id and status <> 'cancelada';
  if v_ja + v_valor > v_total + 0.005 and length(trim(coalesce(p_dados->>'motivo_excedente', ''))) < 5 then
    raise exception 'O valor passa do saldo a faturar (R$ %). Informe o motivo (ex.: aditivo).', reais(v_total - v_ja);
  end if;
  select * into cf from clientes_faturamento where empresa_id = r.empresa_id;
  v_iss := v_tipo = 'nfse' and coalesce((p_dados->>'iss_retido')::boolean, cf.retem_iss, true);
  v_aliq := case when v_iss then coalesce(nullif(p_dados->>'iss_aliquota', '')::numeric, cf.iss_aliquota, 5) else 0 end;
  v_iss_val := round(v_valor * v_aliq / 100, 2);
  if v_tipo = 'recibo' then
    perform pg_advisory_xact_lock(hashtext('fin_recibo'));
    select 'REC-' || to_char(v_ano % 100, 'FM00') || '-' || to_char(count(*) + 1, 'FM000') into v_num
      from fin_notas where tipo = 'recibo' and extract(year from criado_em at time zone 'America/Sao_Paulo') = v_ano;
  end if;
  insert into fin_notas (receber_id, tipo, status, descricao, valor_servico, iss_retido, iss_aliquota, iss_valor, valor_liquido,
    vencimento, numero, emitida_em, competencia, tomador, mensagem, observacao)
  values (r.id, v_tipo, case when v_tipo = 'recibo' then 'emitida' else 'solicitada' end, coalesce(p_dados->>'descricao', ''),
    v_valor, v_iss, v_aliq, v_iss_val, v_valor - v_iss_val, nullif(p_dados->>'vencimento', '')::date, coalesce(v_num, ''),
    case when v_tipo = 'recibo' then ano_atual_data() end, ano_atual_data(),
    coalesce(fin_tomador(r.empresa_id), jsonb_build_object('nome', r.cliente_nome, 'cnpj', r.cliente_cnpj)),
    coalesce(p_dados->>'mensagem', ''), coalesce(p_dados->>'motivo_excedente', ''))
  returning id into v_id;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (r.id, v_id, case when v_tipo = 'recibo' then 'recibo' else 'solicitada' end,
    case when v_tipo = 'recibo' then 'Recibo ' || v_num || ' emitido' else 'NF solicitada ao escritório' end,
    jsonb_build_object('valor', v_valor, 'vencimento', p_dados->>'vencimento'));
  perform fin_receber_sync(r.id);
  return v_id;
end $$;

create or replace function public.vendas_faturamento() returns table (proposta_id uuid, faturado_pct numeric, recebido_pct numeric)
language sql stable security definer set search_path = public as $$
  select r.proposta_id,
    case when fin_valor_faturar(r) > 0 then round(100 * least(coalesce(sum(n.valor_servico) filter (where n.status = 'emitida'), 0) / fin_valor_faturar(r), 1), 1) else 0 end,
    case when coalesce(sum(n.valor_liquido) filter (where n.status = 'emitida'), 0) > 0
      then round(100 * coalesce(sum(n.recebido) filter (where n.status = 'emitida'), 0) / sum(n.valor_liquido) filter (where n.status = 'emitida'), 1) else 0 end
  from fin_receber r left join fin_notas n on n.receber_id = r.id
  where r.proposta_id is not null and r.status <> 'cancelado' and tem_permissao('vendas', 'ler')
  group by r.id
$$;

-- ---------- 2) Envio da NF ao cliente (só o Gabriel envia: portal do cliente ou e-mail) ----------
alter table public.clientes_faturamento
  add column envio_forma text check (envio_forma is null or envio_forma in ('portal', 'email', 'outro')),
  add column envio_portal_url text not null default '',
  add column envio_instrucao text not null default '';

alter table public.fin_notas
  add column envio_pendente boolean not null default false,
  add column enviada_cliente_em timestamptz,
  add column enviada_cliente_por uuid references public.usuarios(id),
  add column envio_obs text not null default '',
  add column envio_comprovante text;

-- NF anexada passa a ficar pendente de envio (as NFs anteriores a este controle não ficam).
create or replace function public.fin_nota_envio_pendente() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.tipo = 'nfse' and new.status = 'emitida' and old.status = 'solicitada' and new.enviada_cliente_em is null then
    new.envio_pendente := true;
  end if;
  if new.status = 'cancelada' then new.envio_pendente := false; end if;
  return new;
end $$;
create trigger fin_notas_envio_pendente before update of status on public.fin_notas
  for each row execute function public.fin_nota_envio_pendente();

create or replace function public.fin_marcar_nf_enviada(p_nota uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare n fin_notas;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status <> 'emitida' then raise exception 'Só NF emitida pode ser marcada como enviada.'; end if;
  update fin_notas set envio_pendente = false, enviada_cliente_em = coalesce(nullif(p_dados->>'data', '')::date::timestamptz, now()),
    enviada_cliente_por = auth.uid(), envio_obs = coalesce(trim(p_dados->>'obs'), ''),
    envio_comprovante = coalesce(nullif(p_dados->>'comprovante', ''), envio_comprovante)
  where id = p_nota;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, p_nota, 'enviada_cliente', 'NF ' || n.numero || ' enviada ao cliente' ||
    case when coalesce(trim(p_dados->>'obs'), '') <> '' then ': ' || trim(p_dados->>'obs') else '' end, p_dados - 'comprovante');
end $$;

-- Desfazer o "enviada" (marcou por engano): volta a ficar pendente.
create or replace function public.fin_desmarcar_nf_enviada(p_nota uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n fin_notas;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status <> 'emitida' or n.enviada_cliente_em is null then raise exception 'Esta NF não está marcada como enviada.'; end if;
  update fin_notas set envio_pendente = true, enviada_cliente_em = null, enviada_cliente_por = null where id = p_nota;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao)
  values (n.receber_id, p_nota, 'envio_desfeito', 'Envio da NF ' || n.numero || ' desmarcado');
end $$;

-- ---------- Permissões e auditoria ----------
alter table public.fin_materiais_cliente enable row level security;
create policy fin_materiais_cliente_ler on public.fin_materiais_cliente for select to authenticated using (tem_permissao('financeiro', 'ler'));
grant select on public.fin_materiais_cliente to authenticated;
create trigger fin_materiais_cliente_auditoria after insert or update on public.fin_materiais_cliente
  for each row execute function registrar_auditoria();

do $$
declare f text;
begin
  foreach f in array array['public.fin_material_lancar(uuid, jsonb)', 'public.fin_material_desfazer(uuid, text)',
    'public.fin_marcar_nf_enviada(uuid, jsonb)', 'public.fin_desmarcar_nf_enviada(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.fin_valor_faturar(fin_receber)', 'public.fin_nota_envio_pendente()'] loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
