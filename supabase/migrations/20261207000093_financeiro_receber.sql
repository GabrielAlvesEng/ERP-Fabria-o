-- Financeiro → À receber e controle de NF (decisão 147, docs/PLANEJAMENTO_FINANCEIRO_RECEBER.md).
-- Opção 1: o ERP monta a mensagem para o escritório emitir a NFS-e; a NF volta em PDF e é anexada.
-- Os campos de fin_notas já seguem a DPS do Emissor Nacional, para a opção 2 (emissão pelo ERP) no futuro.
-- Nada é apagado: nota cancelada e recebimento estornado ficam marcados com motivo.

-- Faturamento por cliente: ISS retido e prazo padrão (resposta 2 do Gabriel: muda por cliente).
create table public.clientes_faturamento (
  empresa_id uuid primary key references public.empresas(id),
  retem_iss boolean not null default true,
  iss_aliquota numeric(5,2) not null default 5 check (iss_aliquota >= 0 and iss_aliquota <= 100),
  prazo_dias integer check (prazo_dias is null or prazo_dias between 0 and 365),
  email_nf text not null default '',
  observacoes text not null default '',
  atualizado_em timestamptz not null default now()
);

-- Um pedido a receber por proposta aprovada, ou avulso (resposta 5: faturamento sem proposta).
create table public.fin_receber (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('proposta', 'avulso')),
  proposta_id uuid unique references public.propostas(id),
  empresa_id uuid references public.empresas(id),
  cliente_nome text not null default '',
  cliente_cnpj text not null default '',
  proposta_codigo text not null default '',
  titulo text not null default '',
  pedido_cliente text not null default '',          -- nº do PC do cliente (resposta 1: "nº do documento" da aprovação)
  valor_total numeric(16,2) not null check (valor_total >= 0),
  prazo_dias integer check (prazo_dias is null or prazo_dias between 0 and 365),  -- resposta 3: vem de Vendas
  status text not null default 'aberto' check (status in ('aberto', 'concluido', 'cancelado')),
  cancelado_motivo text not null default '',
  vendas_status_antes text,                          -- etapa do Kanban antes de o Financeiro mover sozinho
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check ((origem = 'proposta') = (proposta_id is not null))
);
create index fin_receber_empresa_idx on public.fin_receber (empresa_id);

-- Cada NF (ou recibo). Situação de cobrança (a receber, vencida, recebida) é calculada pela data e pelo recebido.
create table public.fin_notas (
  id uuid primary key default gen_random_uuid(),
  receber_id uuid not null references public.fin_receber(id),
  tipo text not null default 'nfse' check (tipo in ('nfse', 'recibo')),
  status text not null default 'solicitada' check (status in ('solicitada', 'emitida', 'cancelada')),
  origem_emissao text not null default 'escritorio' check (origem_emissao in ('escritorio', 'erp')),
  descricao text not null default '',
  valor_servico numeric(16,2) not null check (valor_servico > 0),
  iss_retido boolean not null default false,
  iss_aliquota numeric(5,2) not null default 0,
  iss_valor numeric(16,2) not null default 0 check (iss_valor >= 0),
  retencoes_federais numeric(16,2) not null default 0 check (retencoes_federais >= 0),
  valor_liquido numeric(16,2) not null check (valor_liquido >= 0),
  vencimento date,
  numero text not null default '',
  chave_acesso text not null default '',
  emitida_em date,
  -- Dados da DPS (opção 2): competência, série/nº da DPS, código de tributação nacional e o tomador congelado.
  competencia date,
  dps_serie text not null default '',
  dps_numero text not null default '',
  codigo_tributacao text not null default '14.06.01',
  tomador jsonb not null default '{}',
  mensagem text not null default '',
  pdf_caminho text,
  xml_caminho text,
  recebido numeric(16,2) not null default 0 check (recebido >= 0),
  recebido_em date,
  observacao text not null default '',
  cancelado_motivo text not null default '',
  cancelada_em timestamptz,
  solicitada_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index fin_notas_receber_idx on public.fin_notas (receber_id);
create unique index fin_notas_chave_uni on public.fin_notas (chave_acesso) where chave_acesso <> '' and status <> 'cancelada';

create table public.fin_recebimentos (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null references public.fin_notas(id),
  data date not null,
  valor numeric(16,2) not null check (valor > 0),
  forma text not null default 'transferencia' check (forma in ('pix', 'boleto', 'transferencia', 'deposito', 'cheque', 'dinheiro', 'outro')),
  comprovante_caminho text,
  observacao text not null default '',
  lancado_por uuid default auth.uid() references public.usuarios(id),
  lancado_em timestamptz not null default now(),
  estornado_em timestamptz,
  estornado_por uuid references public.usuarios(id),
  estorno_motivo text not null default ''
);
create index fin_recebimentos_nota_idx on public.fin_recebimentos (nota_id);

create table public.fin_receber_eventos (
  id uuid primary key default gen_random_uuid(),
  receber_id uuid not null references public.fin_receber(id),
  nota_id uuid references public.fin_notas(id),
  tipo text not null,
  descricao text not null,
  dados jsonb not null default '{}',
  usuario_id uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);
create index fin_receber_eventos_idx on public.fin_receber_eventos (receber_id, criado_em desc);

insert into public.configuracoes (chave, valor) values
  ('financeiro_dados_bancarios', to_jsonb('BANCO SINCCRED - AG 0718 - C/C 13019-5'::text))
on conflict (chave) do nothing;

create trigger clientes_faturamento_atualizado before update on public.clientes_faturamento for each row execute function tocar_atualizado_em();
create trigger fin_receber_atualizado before update on public.fin_receber for each row execute function tocar_atualizado_em();
create trigger fin_notas_atualizado before update on public.fin_notas for each row execute function tocar_atualizado_em();

-- Tomador (cliente) a partir do cadastro da empresa.
create or replace function public.fin_tomador(p_empresa uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('nome', e.razao_social, 'cnpj', coalesce(e.cnpj, ''), 'cep', e.cep, 'logradouro', e.logradouro,
    'numero', e.numero, 'complemento', e.complemento, 'bairro', e.bairro, 'cidade', e.cidade, 'uf', e.uf)
  from empresas e where e.id = p_empresa
$$;

-- Recalcula a situação do pedido e move o cartão de Vendas (resposta 4 do Gabriel):
-- 100% faturado → Emitido NF; 100% recebido → Pago; se voltar a faltar (NF cancelada, estorno), volta a etapa.
create or replace function public.fin_receber_sync(p_receber uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r fin_receber; v_fat numeric; v_liq numeric; v_rec numeric; v_tot_fat boolean; v_tot_rec boolean;
  v_prop propostas; v_para text;
begin
  select * into r from fin_receber where id = p_receber for update;
  if not found or r.status = 'cancelado' then return; end if;
  select coalesce(sum(valor_servico), 0), coalesce(sum(valor_liquido), 0), coalesce(sum(recebido), 0)
    into v_fat, v_liq, v_rec from fin_notas where receber_id = r.id and status = 'emitida';
  v_tot_fat := r.valor_total > 0 and v_fat >= r.valor_total - 0.005;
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

-- Proposta aprovada vira pedido a receber (e as já aprovadas entram abaixo).
create or replace function public.fin_aprovacao_criada() returns trigger
language plpgsql security definer set search_path = public as $$
declare p propostas; e empresas; cf clientes_faturamento;
begin
  select * into p from propostas where id = new.proposta_id;
  select * into e from empresas where id = p.empresa_id;
  select * into cf from clientes_faturamento where empresa_id = p.empresa_id;
  insert into fin_receber (origem, proposta_id, empresa_id, cliente_nome, cliente_cnpj, proposta_codigo, titulo, pedido_cliente, valor_total, prazo_dias)
  values ('proposta', p.id, p.empresa_id, coalesce(e.razao_social, ''), coalesce(e.cnpj, ''), p.codigo, coalesce(p.titulo, ''),
    coalesce(new.numero_documento, ''), new.valor_aprovado, cf.prazo_dias)
  on conflict (proposta_id) do update set valor_total = excluded.valor_total, status = 'aberto', cancelado_motivo = '',
    pedido_cliente = case when excluded.pedido_cliente <> '' then excluded.pedido_cliente else fin_receber.pedido_cliente end,
    titulo = excluded.titulo;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  select id, 'criado', 'Pedido a receber pela aprovação da proposta ' || p.codigo, jsonb_build_object('valor', new.valor_aprovado)
  from fin_receber where proposta_id = p.id;
  return new;
end $$;
create trigger proposta_aprovacoes_fin after insert on public.proposta_aprovacoes for each row execute function fin_aprovacao_criada();

-- Proposta que sai das etapas de aprovada (Administração voltou para Enviados) cancela o pedido sem NF.
create or replace function public.fin_proposta_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status not in ('Aprovado', 'Finalizado', 'Emitido NF', 'Pago') and old.status in ('Aprovado', 'Finalizado', 'Emitido NF', 'Pago') then
    update fin_receber r set status = 'cancelado', cancelado_motivo = 'Proposta voltou para ' || new.status
     where r.proposta_id = new.id and not exists (select 1 from fin_notas n where n.receber_id = r.id and n.status <> 'cancelada');
  end if;
  return new;
end $$;
create trigger propostas_fin_status after update of status on public.propostas for each row execute function fin_proposta_status();

-- Prazo de pagamento informado em Vendas ao aprovar (resposta 3).
create or replace function public.fin_definir_prazo_pedido(p_proposta uuid, p_dias integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tem_permissao('vendas', 'aprovar') or tem_permissao('financeiro', 'editar')) then raise exception 'Sem permissão.'; end if;
  if p_dias is not null and (p_dias < 0 or p_dias > 365) then raise exception 'Prazo entre 0 e 365 dias.'; end if;
  update fin_receber set prazo_dias = p_dias where proposta_id = p_proposta;
end $$;

-- Pedido avulso (sem proposta no ERP).
create or replace function public.fin_criar_avulso(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; e empresas; v_emp uuid := nullif(p_dados->>'empresa_id', '')::uuid; v_valor numeric := (p_dados->>'valor_total')::numeric;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor do pedido.'; end if;
  if v_emp is not null then select * into e from empresas where id = v_emp; end if;
  if coalesce(e.razao_social, trim(p_dados->>'cliente_nome'), '') = '' then raise exception 'Informe o cliente.'; end if;
  insert into fin_receber (origem, empresa_id, cliente_nome, cliente_cnpj, titulo, pedido_cliente, valor_total, prazo_dias)
  values ('avulso', v_emp, coalesce(e.razao_social, trim(p_dados->>'cliente_nome')), coalesce(e.cnpj, regexp_replace(coalesce(p_dados->>'cliente_cnpj', ''), '\D', '', 'g')),
    coalesce(p_dados->>'titulo', ''), coalesce(p_dados->>'pedido_cliente', ''), v_valor, nullif(p_dados->>'prazo_dias', '')::integer)
  returning id into v_id;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados) values (v_id, 'criado', 'Pedido avulso criado', jsonb_build_object('valor', v_valor));
  return v_id;
end $$;

-- Ajustes do pedido: nº do PC, prazo; valor e título só no avulso.
create or replace function public.fin_editar_receber(p_receber uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r fin_receber;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into r from fin_receber where id = p_receber for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  update fin_receber set
    pedido_cliente = coalesce(p_dados->>'pedido_cliente', pedido_cliente),
    prazo_dias = case when p_dados ? 'prazo_dias' then nullif(p_dados->>'prazo_dias', '')::integer else prazo_dias end,
    titulo = case when origem = 'avulso' then coalesce(p_dados->>'titulo', titulo) else titulo end,
    valor_total = case when origem = 'avulso' and nullif(p_dados->>'valor_total', '') is not null then (p_dados->>'valor_total')::numeric else valor_total end
  where id = p_receber;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados) values (p_receber, 'editado', 'Dados do pedido alterados', p_dados);
  perform fin_receber_sync(p_receber);
end $$;

-- Faturar: cria a NF solicitada (mensagem para o escritório) ou o recibo (já emitido, numerado REC-AA-NNN).
create or replace function public.fin_faturar(p_receber uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r fin_receber; cf clientes_faturamento; v_id uuid; v_tipo text := coalesce(p_dados->>'tipo', 'nfse');
  v_valor numeric := round((p_dados->>'valor')::numeric, 2); v_ja numeric; v_iss boolean; v_aliq numeric; v_iss_val numeric;
  v_num text; v_ano integer := extract(year from ano_atual_data())::integer;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão para faturar.'; end if;
  if v_tipo not in ('nfse', 'recibo') then raise exception 'Tipo inválido.'; end if;
  select * into r from fin_receber where id = p_receber for update;
  if not found or r.status = 'cancelado' then raise exception 'Pedido não encontrado ou cancelado.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor a faturar.'; end if;
  select coalesce(sum(valor_servico), 0) into v_ja from fin_notas where receber_id = r.id and status <> 'cancelada';
  if v_ja + v_valor > r.valor_total + 0.005 and length(trim(coalesce(p_dados->>'motivo_excedente', ''))) < 5 then
    raise exception 'O valor passa do saldo a faturar (%). Informe o motivo (ex.: aditivo).', to_char(r.valor_total - v_ja, 'FM999G999G990D00');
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

-- A NF que o escritório devolveu: dados lidos do PDF (conferidos na tela) e arquivos.
create or replace function public.fin_registrar_nf(p_nota uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare n fin_notas; v_serv numeric; v_iss numeric; v_fed numeric; v_liq numeric;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status = 'cancelada' or n.tipo <> 'nfse' then raise exception 'Nota não encontrada ou cancelada.'; end if;
  if coalesce(trim(p_dados->>'numero'), '') = '' then raise exception 'Informe o número da NF.'; end if;
  if coalesce(p_dados->>'pdf_caminho', n.pdf_caminho, '') = '' then raise exception 'Anexe o PDF da NF.'; end if;
  v_serv := coalesce(nullif(p_dados->>'valor_servico', '')::numeric, n.valor_servico);
  v_iss := coalesce(nullif(p_dados->>'iss_valor', '')::numeric, 0);
  v_fed := coalesce(nullif(p_dados->>'retencoes_federais', '')::numeric, 0);
  v_liq := coalesce(nullif(p_dados->>'valor_liquido', '')::numeric, v_serv - v_iss - v_fed);
  if n.recebido > v_liq + 0.005 then raise exception 'O valor líquido fica menor que o já recebido.'; end if;
  update fin_notas set status = 'emitida', numero = trim(p_dados->>'numero'),
    chave_acesso = regexp_replace(coalesce(p_dados->>'chave_acesso', ''), '\D', '', 'g'),
    emitida_em = coalesce(nullif(p_dados->>'emitida_em', '')::date, ano_atual_data()),
    competencia = coalesce(nullif(p_dados->>'competencia', '')::date, competencia),
    dps_serie = coalesce(p_dados->>'dps_serie', dps_serie), dps_numero = coalesce(p_dados->>'dps_numero', dps_numero),
    valor_servico = v_serv, iss_retido = v_iss > 0, iss_valor = v_iss,
    iss_aliquota = coalesce(nullif(p_dados->>'iss_aliquota', '')::numeric, case when v_iss > 0 then iss_aliquota else 0 end),
    retencoes_federais = v_fed, valor_liquido = v_liq,
    vencimento = coalesce(nullif(p_dados->>'vencimento', '')::date, vencimento),
    pdf_caminho = coalesce(nullif(p_dados->>'pdf_caminho', ''), pdf_caminho),
    xml_caminho = coalesce(nullif(p_dados->>'xml_caminho', ''), xml_caminho)
  where id = p_nota;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, p_nota, 'emitida', 'NF ' || trim(p_dados->>'numero') || ' anexada', p_dados - 'pdf_caminho' - 'xml_caminho');
  perform fin_receber_sync(n.receber_id);
end $$;

-- Cancelar: solicitada com financeiro.editar; emitida com financeiro.critica. Com recebimento, estorne antes.
create or replace function public.fin_cancelar_nota(p_nota uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare n fin_notas;
begin
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status = 'cancelada' then raise exception 'Nota não encontrada ou já cancelada.'; end if;
  if not tem_permissao('financeiro', case when n.status = 'emitida' then 'critica' else 'editar' end) then
    raise exception 'Sem permissão para cancelar esta nota.';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Informe o motivo do cancelamento.'; end if;
  if n.recebido > 0 then raise exception 'A nota tem recebimento. Estorne o recebimento antes de cancelar.'; end if;
  update fin_notas set status = 'cancelada', cancelado_motivo = trim(p_motivo), cancelada_em = now() where id = p_nota;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, p_nota, 'cancelada', 'Nota ' || coalesce(nullif(n.numero, ''), 'solicitada') || ' cancelada', jsonb_build_object('motivo', p_motivo));
  perform fin_receber_sync(n.receber_id);
end $$;

create or replace function public.fin_nota_recalcular(p_nota uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_soma numeric; v_ult date; v_liq numeric;
begin
  select coalesce(sum(valor), 0), max(data) into v_soma, v_ult from fin_recebimentos where nota_id = p_nota and estornado_em is null;
  select valor_liquido into v_liq from fin_notas where id = p_nota;
  update fin_notas set recebido = v_soma, recebido_em = case when v_soma >= v_liq - 0.005 then v_ult end where id = p_nota;
end $$;

-- Baixa (pode ser parcial).
create or replace function public.fin_registrar_recebimento(p_nota uuid, p_data date, p_valor numeric, p_forma text, p_comprovante text, p_obs text)
returns uuid language plpgsql security definer set search_path = public as $$
declare n fin_notas; v_id uuid;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status <> 'emitida' then raise exception 'Só nota emitida recebe baixa.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe o valor recebido.'; end if;
  if n.recebido + p_valor > n.valor_liquido + 0.005 then
    raise exception 'O valor passa do que falta receber (%).', to_char(n.valor_liquido - n.recebido, 'FM999G999G990D00');
  end if;
  insert into fin_recebimentos (nota_id, data, valor, forma, comprovante_caminho, observacao)
  values (p_nota, coalesce(p_data, ano_atual_data()), round(p_valor, 2), coalesce(nullif(p_forma, ''), 'transferencia'), nullif(p_comprovante, ''), coalesce(p_obs, ''))
  returning id into v_id;
  perform fin_nota_recalcular(p_nota);
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, p_nota, 'recebimento', 'Recebimento lançado na ' || case when n.tipo = 'recibo' then 'recibo ' else 'NF ' end || n.numero,
    jsonb_build_object('valor', p_valor, 'data', p_data, 'forma', p_forma));
  perform fin_receber_sync(n.receber_id);
  return v_id;
end $$;

create or replace function public.fin_estornar_recebimento(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare rc fin_recebimentos; n fin_notas;
begin
  if not tem_permissao('financeiro', 'critica') then raise exception 'Somente quem tem a permissão crítica do Financeiro estorna.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Informe o motivo do estorno.'; end if;
  select * into rc from fin_recebimentos where id = p_id for update;
  if not found or rc.estornado_em is not null then raise exception 'Recebimento não encontrado ou já estornado.'; end if;
  update fin_recebimentos set estornado_em = now(), estornado_por = auth.uid(), estorno_motivo = trim(p_motivo) where id = p_id;
  perform fin_nota_recalcular(rc.nota_id);
  select * into n from fin_notas where id = rc.nota_id;
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, n.id, 'estorno', 'Recebimento estornado', jsonb_build_object('valor', rc.valor, 'motivo', p_motivo));
  perform fin_receber_sync(n.receber_id);
end $$;

-- Vendas vê só a porcentagem faturada e recebida de cada proposta (sem valores).
create or replace function public.vendas_faturamento() returns table (proposta_id uuid, faturado_pct numeric, recebido_pct numeric)
language sql stable security definer set search_path = public as $$
  select r.proposta_id,
    case when r.valor_total > 0 then round(100 * least(coalesce(sum(n.valor_servico) filter (where n.status = 'emitida'), 0) / r.valor_total, 1), 1) else 0 end,
    case when coalesce(sum(n.valor_liquido) filter (where n.status = 'emitida'), 0) > 0
      then round(100 * coalesce(sum(n.recebido) filter (where n.status = 'emitida'), 0) / sum(n.valor_liquido) filter (where n.status = 'emitida'), 1) else 0 end
  from fin_receber r left join fin_notas n on n.receber_id = r.id
  where r.proposta_id is not null and r.status <> 'cancelado' and tem_permissao('vendas', 'ler')
  group by r.id
$$;

-- Leitura (RLS) e escrita só pelas funções, menos o cadastro por cliente.
alter table public.clientes_faturamento enable row level security;
alter table public.fin_receber enable row level security;
alter table public.fin_notas enable row level security;
alter table public.fin_recebimentos enable row level security;
alter table public.fin_receber_eventos enable row level security;
create policy clientes_faturamento_ler on public.clientes_faturamento for select to authenticated using (tem_permissao('financeiro', 'ler'));
create policy clientes_faturamento_criar on public.clientes_faturamento for insert to authenticated with check (tem_permissao('financeiro', 'editar'));
create policy clientes_faturamento_editar on public.clientes_faturamento for update to authenticated
  using (tem_permissao('financeiro', 'editar')) with check (tem_permissao('financeiro', 'editar'));
create policy fin_receber_ler on public.fin_receber for select to authenticated using (tem_permissao('financeiro', 'ler'));
create policy fin_notas_ler on public.fin_notas for select to authenticated using (tem_permissao('financeiro', 'ler'));
create policy fin_recebimentos_ler on public.fin_recebimentos for select to authenticated using (tem_permissao('financeiro', 'ler'));
create policy fin_receber_eventos_ler on public.fin_receber_eventos for select to authenticated using (tem_permissao('financeiro', 'ler'));
grant select, insert, update on public.clientes_faturamento to authenticated;
grant select on public.fin_receber, public.fin_notas, public.fin_recebimentos, public.fin_receber_eventos to authenticated;

-- Arquivos: bucket privado 'financeiro', pasta receber/<id do pedido>/.
create policy financeiro_enviar_receber on storage.objects for insert to authenticated
  with check (bucket_id = 'financeiro' and tem_permissao('financeiro', 'editar') and (storage.foldername(name))[1] = 'receber'
    and exists (select 1 from public.fin_receber r where r.id::text = (storage.foldername(name))[2]));

do $$
declare t text; f text;
begin
  foreach t in array array['clientes_faturamento', 'fin_receber', 'fin_notas', 'fin_recebimentos'] loop
    execute format('create trigger %I after insert or update on public.%I for each row execute function registrar_auditoria()', t || '_auditoria', t);
  end loop;
  foreach f in array array[
    'public.fin_definir_prazo_pedido(uuid, integer)', 'public.fin_criar_avulso(jsonb)', 'public.fin_editar_receber(uuid, jsonb)',
    'public.fin_faturar(uuid, jsonb)', 'public.fin_registrar_nf(uuid, jsonb)', 'public.fin_cancelar_nota(uuid, text)',
    'public.fin_registrar_recebimento(uuid, date, numeric, text, text, text)', 'public.fin_estornar_recebimento(uuid, text)',
    'public.vendas_faturamento()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.fin_tomador(uuid)', 'public.fin_receber_sync(uuid)', 'public.fin_aprovacao_criada()',
    'public.fin_proposta_status()', 'public.fin_nota_recalcular(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Propostas já aprovadas entram como pedidos a receber (a última aprovação de cada uma).
insert into public.fin_receber (origem, proposta_id, empresa_id, cliente_nome, cliente_cnpj, proposta_codigo, titulo, pedido_cliente, valor_total)
select 'proposta', p.id, p.empresa_id, coalesce(e.razao_social, ''), coalesce(e.cnpj, ''), p.codigo, coalesce(p.titulo, ''), coalesce(a.numero_documento, ''), a.valor_aprovado
from public.propostas p
join lateral (select * from public.proposta_aprovacoes x where x.proposta_id = p.id order by x.criado_em desc limit 1) a on true
left join public.empresas e on e.id = p.empresa_id
where p.excluido_em is null and p.status in ('Aprovado', 'Finalizado', 'Emitido NF', 'Pago')
on conflict (proposta_id) do nothing;
