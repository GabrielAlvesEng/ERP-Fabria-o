-- Decisão 159 (09/12/2026): serviço de corte a laser para clientes de fora, no molde do Munck (decisão 158).
-- Alinhado com o Gabriel no chat do projeto (09/12) e aprovado ("Pode fazer"):
-- * Clientes do laser: cadastro próprio (não é Empresas nem os clientes do munck).
-- * Orçamento padrão (LS-AA-NNN): valor da hora por material e gás (inox 0-16 mm sem e com nitrogênio; carbono 0-5 mm sem
--   oxigênio e 5-25 mm com oxigênio) e R$/kg do inox e do carbono para quando o material é da Fabriaço.
-- * Serviço do cliente (SL-AA-NNN): ADM ou operador lança com os DXF/IGES do cliente e diz se o material é do cliente ou nosso;
--   entra na fila do laser; o operador cronometra ou digita o tempo de corte.
-- * Cobrança: mínimo de 1 h por serviço (até 1 h cobra 1 h; acima, o tempo real, ex. 1h20).
-- * Fechamento quando quiser, juntando vários serviços do cliente; ADM informa os kg de material; vira à receber avulso.
-- * Valores só para quem tem a permissão individual "Laser: aprovar": Gabriel, Pedro, Caio, Guilherme e Fabiano (quando tiver login).

insert into public.permissoes (modulo, acao) values ('laser', 'criar'), ('laser', 'aprovar') on conflict do nothing;

create or replace function public.laser_pode_valores() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuario_permissoes up join permissoes pm on pm.id = up.permissao_id join usuarios u on u.id = up.usuario_id
                  where up.usuario_id = auth.uid() and u.ativo and up.concedida and pm.modulo = 'laser' and pm.acao = 'aprovar');
$$;

-- Preço por material/gás: chaves fixas.
create or replace function public.laser_valores_validos(v jsonb) returns boolean
language sql immutable as $$
  select v is not null and jsonb_typeof(v) = 'object' and not exists (
    select 1 from jsonb_each(v) e
    where e.key not in ('inox_sem', 'inox_n2', 'carbono_sem', 'carbono_o2', 'kg_inox', 'kg_carbono')
       or case jsonb_typeof(e.value) when 'null' then false when 'number' then (e.value)::numeric < 0 else true end);
$$;

create table public.laser_clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) >= 2),
  razao_social text not null default '',
  documento text not null default '',
  inscricao_estadual text not null default '',
  contato text not null default '',
  telefone text not null default '',
  email text not null default '',
  endereco text not null default '',
  cidade text not null default '',
  prazo_dias integer check (prazo_dias is null or prazo_dias between 0 and 365),
  observacoes text not null default '',
  ativo boolean not null default true,
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index laser_clientes_nome_idx on public.laser_clientes (lower(trim(nome)));

create table public.laser_cliente_precos (
  cliente_id uuid primary key references public.laser_clientes(id),
  valores jsonb not null default '{}' check (laser_valores_validos(valores)),
  atualizado_por uuid default auth.uid() references public.usuarios(id),
  atualizado_em timestamptz not null default now()
);

create table public.laser_orcamentos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  cliente_id uuid not null references public.laser_clientes(id),
  data date not null default current_date,
  validade_dias integer not null default 15 check (validade_dias between 1 and 365),
  valores jsonb not null check (laser_valores_validos(valores)),
  servico text not null default '',
  previsao text not null default '',
  observacoes text not null default '',
  status text not null default 'emitido' check (status in ('emitido', 'aprovado', 'recusado', 'cancelado')),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table public.laser_pacotes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.laser_clientes(id),
  cliente_nome text not null,
  valores jsonb not null check (laser_valores_validos(valores)),
  minutos_cobrados integer not null,
  valor_corte numeric(14,2) not null,
  valor_material numeric(14,2) not null default 0,
  extras numeric(12,2) not null default 0 check (extras >= 0),
  extras_descricao text not null default '',
  valor_total numeric(14,2) not null check (valor_total > 0),
  receber_id uuid references public.fin_receber(id),
  reaberto_em timestamptz,
  reaberto_por uuid references public.usuarios(id),
  reaberto_motivo text not null default '',
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);

-- Serviço do cliente na fila do laser. Sem valores (o operador lê).
create table public.laser_servicos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  cliente_id uuid not null references public.laser_clientes(id),
  descricao text not null default '',
  forma text not null default 'chapa' check (forma in ('chapa', 'tubo')),
  tipo_corte text not null check (tipo_corte in ('inox_sem', 'inox_n2', 'carbono_sem', 'carbono_o2')),
  espessura text not null default '',
  material_nosso boolean not null default false,
  prazo date,
  observacoes text not null default '',
  status text not null default 'fila' check (status in ('fila', 'cortando', 'cortado', 'fechado', 'cancelado')),
  minutos integer not null default 0 check (minutos >= 0),
  cronometro_inicio timestamptz,
  operador_id uuid references public.usuarios(id),
  cortado_em timestamptz,
  cancelado_motivo text not null default '',
  pacote_id uuid references public.laser_pacotes(id),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index laser_servicos_status_idx on public.laser_servicos (status, cliente_id);

create table public.laser_servico_arquivos (
  id uuid primary key default gen_random_uuid(),
  servico_id uuid not null references public.laser_servicos(id),
  nome text not null,
  caminho text not null unique,
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);
create index laser_servico_arquivos_idx on public.laser_servico_arquivos (servico_id);

-- Valores de cada serviço no pacote (kg de material informado no fechamento).
create table public.laser_pacote_itens (
  pacote_id uuid not null references public.laser_pacotes(id),
  servico_id uuid not null references public.laser_servicos(id),
  minutos integer not null,
  minutos_cobrados integer not null,
  valor_hora numeric(12,2) not null,
  kg numeric(12,3) not null default 0,
  valor_kg numeric(12,2) not null default 0,
  valor numeric(14,2) not null,
  primary key (pacote_id, servico_id)
);

create trigger laser_clientes_atualizado before update on public.laser_clientes for each row execute function tocar_atualizado_em();
create trigger laser_orcamentos_atualizado before update on public.laser_orcamentos for each row execute function tocar_atualizado_em();
create trigger laser_servicos_atualizado before update on public.laser_servicos for each row execute function tocar_atualizado_em();
create trigger laser_clientes_auditoria after insert or update on public.laser_clientes for each row execute function registrar_auditoria();
create trigger laser_cliente_precos_auditoria after insert or update on public.laser_cliente_precos for each row execute function registrar_auditoria();
create trigger laser_orcamentos_auditoria after insert or update on public.laser_orcamentos for each row execute function registrar_auditoria();
create trigger laser_servicos_auditoria after insert or update on public.laser_servicos for each row execute function registrar_auditoria();
create trigger laser_pacotes_auditoria after insert or update on public.laser_pacotes for each row execute function registrar_auditoria();

alter table public.laser_clientes enable row level security;
alter table public.laser_cliente_precos enable row level security;
alter table public.laser_orcamentos enable row level security;
alter table public.laser_pacotes enable row level security;
alter table public.laser_servicos enable row level security;
alter table public.laser_servico_arquivos enable row level security;
alter table public.laser_pacote_itens enable row level security;
create policy laser_clientes_ler on public.laser_clientes for select to authenticated using (tem_permissao('laser', 'ler') or tem_permissao('financeiro', 'ler'));
create policy laser_servicos_ler on public.laser_servicos for select to authenticated using (tem_permissao('laser', 'ler') or tem_permissao('financeiro', 'ler'));
create policy laser_servico_arquivos_ler on public.laser_servico_arquivos for select to authenticated using (tem_permissao('laser', 'ler'));
create policy laser_cliente_precos_ler on public.laser_cliente_precos for select to authenticated using (laser_pode_valores());
create policy laser_orcamentos_ler on public.laser_orcamentos for select to authenticated using (laser_pode_valores());
create policy laser_pacotes_ler on public.laser_pacotes for select to authenticated using (laser_pode_valores() or tem_permissao('financeiro', 'ler'));
create policy laser_pacote_itens_ler on public.laser_pacote_itens for select to authenticated using (laser_pode_valores() or tem_permissao('financeiro', 'ler'));
grant select on public.laser_clientes, public.laser_cliente_precos, public.laser_orcamentos, public.laser_pacotes, public.laser_servicos,
  public.laser_servico_arquivos, public.laser_pacote_itens to authenticated;

-- Arquivos: DXF/IGES/PDF do cliente (quem lança serviço) e a foto da máquina (quem cuida dos valores).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('laser', 'laser', false, 52428800, array['application/pdf', 'application/dxf', 'image/vnd.dxf', 'image/x-dxf', 'model/iges', 'application/iges',
  'application/octet-stream', 'model/step', 'application/step', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
create policy laser_arquivos_ler on storage.objects for select to authenticated
  using (bucket_id = 'laser' and (tem_permissao('laser', 'ler') or owner = auth.uid()));
create policy laser_arquivos_servicos on storage.objects for insert to authenticated
  with check (bucket_id = 'laser' and (storage.foldername(name))[1] = 'servicos' and (tem_permissao('laser', 'criar') or tem_permissao('laser', 'editar')));
create policy laser_arquivos_maquina on storage.objects for insert to authenticated
  with check (bucket_id = 'laser' and (storage.foldername(name))[1] = 'maquina' and laser_pode_valores());

create or replace function public.laser_proximo_numero(p_prefixo text, p_data date, p_tabela text) returns text
language plpgsql security definer set search_path = public as $$
declare v_seq integer; v_pre text := p_prefixo || '-' || to_char(p_data, 'YY') || '-';
begin
  perform pg_advisory_xact_lock(hashtext('laser_numero_' || p_tabela));
  execute format('select coalesce(max(split_part(numero, ''-'', 3)::integer), 0) + 1 from %I where numero like $1', p_tabela) into v_seq using v_pre || '%';
  return v_pre || lpad(v_seq::text, 3, '0');
end $$;
revoke execute on function public.laser_proximo_numero(text, date, text) from public, anon, authenticated;

create or replace function public.laser_cliente_salvar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p_dados->>'id', '')::uuid; v_nome text := trim(coalesce(p_dados->>'nome', ''));
begin
  if not laser_pode_valores() then raise exception 'Só quem tem "Laser: aprovar" cadastra clientes do laser.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do cliente.'; end if;
  if exists (select 1 from laser_clientes where lower(trim(nome)) = lower(v_nome) and id is distinct from v_id) then
    raise exception 'Já existe um cliente do laser com esse nome.';
  end if;
  if v_id is null then
    insert into laser_clientes (nome, razao_social, documento, inscricao_estadual, contato, telefone, email, endereco, cidade, prazo_dias, observacoes)
    values (v_nome, trim(coalesce(p_dados->>'razao_social', '')), trim(coalesce(p_dados->>'documento', '')), trim(coalesce(p_dados->>'inscricao_estadual', '')),
      trim(coalesce(p_dados->>'contato', '')), trim(coalesce(p_dados->>'telefone', '')), trim(coalesce(p_dados->>'email', '')),
      trim(coalesce(p_dados->>'endereco', '')), trim(coalesce(p_dados->>'cidade', '')), nullif(p_dados->>'prazo_dias', '')::integer, coalesce(p_dados->>'observacoes', ''))
    returning id into v_id;
  else
    update laser_clientes set nome = v_nome, razao_social = trim(coalesce(p_dados->>'razao_social', '')), documento = trim(coalesce(p_dados->>'documento', '')),
      inscricao_estadual = trim(coalesce(p_dados->>'inscricao_estadual', '')), contato = trim(coalesce(p_dados->>'contato', '')),
      telefone = trim(coalesce(p_dados->>'telefone', '')), email = trim(coalesce(p_dados->>'email', '')), endereco = trim(coalesce(p_dados->>'endereco', '')),
      cidade = trim(coalesce(p_dados->>'cidade', '')), prazo_dias = nullif(p_dados->>'prazo_dias', '')::integer, observacoes = coalesce(p_dados->>'observacoes', ''),
      ativo = coalesce((p_dados->>'ativo')::boolean, ativo)
    where id = v_id;
    if not found then raise exception 'Cliente não encontrado.'; end if;
  end if;
  if p_dados ? 'valores' then
    if not laser_valores_validos(p_dados->'valores') then raise exception 'Valores inválidos.'; end if;
    insert into laser_cliente_precos (cliente_id, valores) values (v_id, p_dados->'valores')
    on conflict (cliente_id) do update set valores = excluded.valores, atualizado_por = auth.uid(), atualizado_em = now();
  end if;
  return v_id;
end $$;

create or replace function public.laser_orcamento_salvar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p_dados->>'id', '')::uuid; v_data date := coalesce(nullif(p_dados->>'data', '')::date, current_date);
  v_cid uuid := nullif(p_dados->>'cliente_id', '')::uuid; v_val jsonb := p_dados->'valores';
begin
  if not laser_pode_valores() then raise exception 'Só quem tem "Laser: aprovar" faz orçamento do laser.'; end if;
  if v_cid is null or not exists (select 1 from laser_clientes where id = v_cid) then raise exception 'Escolha o cliente.'; end if;
  if not laser_valores_validos(v_val) then raise exception 'Valores inválidos.'; end if;
  if not exists (select 1 from jsonb_each(v_val) e where e.key in ('inox_sem', 'inox_n2', 'carbono_sem', 'carbono_o2') and jsonb_typeof(e.value) = 'number') then
    raise exception 'Informe pelo menos um valor da hora.';
  end if;
  if v_id is null then
    insert into laser_orcamentos (numero, cliente_id, data, validade_dias, valores, servico, previsao, observacoes)
    values (laser_proximo_numero('LS', v_data, 'laser_orcamentos'), v_cid, v_data, coalesce(nullif(p_dados->>'validade_dias', '')::integer, 15), v_val,
      coalesce(p_dados->>'servico', ''), coalesce(p_dados->>'previsao', ''), coalesce(p_dados->>'observacoes', ''))
    returning id into v_id;
  else
    update laser_orcamentos set cliente_id = v_cid, data = v_data, validade_dias = coalesce(nullif(p_dados->>'validade_dias', '')::integer, validade_dias),
      valores = v_val, servico = coalesce(p_dados->>'servico', ''), previsao = coalesce(p_dados->>'previsao', ''), observacoes = coalesce(p_dados->>'observacoes', '')
    where id = v_id and status <> 'cancelado';
    if not found then raise exception 'Orçamento não encontrado ou cancelado.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.laser_orcamento_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o laser_orcamentos;
begin
  if not laser_pode_valores() then raise exception 'Sem permissão.'; end if;
  if p_status not in ('emitido', 'aprovado', 'recusado', 'cancelado') then raise exception 'Situação inválida.'; end if;
  update laser_orcamentos set status = p_status where id = p_id returning * into o;
  if not found then raise exception 'Orçamento não encontrado.'; end if;
  -- Aprovado: os valores passam a ser os do cliente (usados no fechamento).
  if p_status = 'aprovado' then
    insert into laser_cliente_precos (cliente_id, valores) values (o.cliente_id, o.valores)
    on conflict (cliente_id) do update set valores = excluded.valores, atualizado_por = auth.uid(), atualizado_em = now();
  end if;
end $$;

create or replace function public.laser_salvar_modelo(p_valor jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not laser_pode_valores() then raise exception 'Sem permissão.'; end if;
  if p_valor is null or jsonb_typeof(p_valor) <> 'object' then raise exception 'Modelo inválido.'; end if;
  insert into configuracoes (chave, valor) values ('laser_orcamento', p_valor)
  on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();
end $$;

-- Serviço: ADM ou operador lança (com os arquivos do cliente) e ele entra na fila.
create or replace function public.laser_servico_salvar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p_dados->>'id', '')::uuid; v_cid uuid := nullif(p_dados->>'cliente_id', '')::uuid; v_tipo text := p_dados->>'tipo_corte';
begin
  if not (tem_permissao('laser', 'criar') or tem_permissao('laser', 'editar')) then raise exception 'Sem permissão para lançar serviço do laser.'; end if;
  if v_cid is null or not exists (select 1 from laser_clientes where id = v_cid) then raise exception 'Escolha o cliente.'; end if;
  if v_tipo is null or v_tipo not in ('inox_sem', 'inox_n2', 'carbono_sem', 'carbono_o2') then raise exception 'Escolha o material e o gás do corte.'; end if;
  if v_id is null then
    insert into laser_servicos (numero, cliente_id, descricao, forma, tipo_corte, espessura, material_nosso, prazo, observacoes)
    values (laser_proximo_numero('SL', current_date, 'laser_servicos'), v_cid, coalesce(p_dados->>'descricao', ''), coalesce(nullif(p_dados->>'forma', ''), 'chapa'),
      v_tipo, coalesce(p_dados->>'espessura', ''), coalesce((p_dados->>'material_nosso')::boolean, false), nullif(p_dados->>'prazo', '')::date, coalesce(p_dados->>'observacoes', ''))
    returning id into v_id;
  else
    update laser_servicos set cliente_id = v_cid, descricao = coalesce(p_dados->>'descricao', ''), forma = coalesce(nullif(p_dados->>'forma', ''), forma),
      tipo_corte = v_tipo, espessura = coalesce(p_dados->>'espessura', ''), material_nosso = coalesce((p_dados->>'material_nosso')::boolean, material_nosso),
      prazo = nullif(p_dados->>'prazo', '')::date, observacoes = coalesce(p_dados->>'observacoes', '')
    where id = v_id and status in ('fila', 'cortando', 'cortado');
    if not found then raise exception 'Serviço não encontrado ou já fechado.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.laser_servico_arquivo(p_servico uuid, p_nome text, p_caminho text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tem_permissao('laser', 'criar') or tem_permissao('laser', 'editar')) then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from laser_servicos where id = p_servico) then raise exception 'Serviço não encontrado.'; end if;
  if p_caminho is null or p_caminho not like 'servicos/' || p_servico::text || '/%' then raise exception 'Caminho inválido.'; end if;
  insert into laser_servico_arquivos (servico_id, nome, caminho) values (p_servico, coalesce(nullif(trim(p_nome), ''), 'arquivo'), p_caminho)
  on conflict (caminho) do nothing;
end $$;

-- Cronômetro e tempo. iniciar / pausar / concluir (concluir com p_minutos grava o tempo digitado).
create or replace function public.laser_servico_tempo(p_id uuid, p_acao text, p_minutos integer default null) returns void
language plpgsql security definer set search_path = public as $$
declare s laser_servicos; v_corrido integer := 0;
begin
  if not (tem_permissao('laser', 'editar') or tem_permissao('laser', 'criar')) then raise exception 'Sem permissão.'; end if;
  select * into s from laser_servicos where id = p_id for update;
  if not found or s.status not in ('fila', 'cortando', 'cortado') then raise exception 'Serviço não encontrado ou já fechado.'; end if;
  if s.cronometro_inicio is not null then v_corrido := greatest(1, ceil(extract(epoch from now() - s.cronometro_inicio) / 60)::integer); end if;
  if p_acao = 'iniciar' then
    if s.cronometro_inicio is not null then return; end if;
    update laser_servicos set cronometro_inicio = now(), status = 'cortando', operador_id = coalesce(operador_id, auth.uid()) where id = p_id;
  elsif p_acao = 'pausar' then
    update laser_servicos set minutos = minutos + v_corrido, cronometro_inicio = null where id = p_id;
  elsif p_acao = 'concluir' then
    if p_minutos is not null and (p_minutos < 1 or p_minutos > 100000) then raise exception 'Tempo inválido.'; end if;
    if p_minutos is null and s.minutos + v_corrido < 1 then raise exception 'Informe o tempo de corte.'; end if;
    update laser_servicos set minutos = coalesce(p_minutos, minutos + v_corrido), cronometro_inicio = null, status = 'cortado',
      cortado_em = coalesce(cortado_em, now()), operador_id = coalesce(operador_id, auth.uid()) where id = p_id;
  elsif p_acao = 'voltar' then
    update laser_servicos set status = 'fila', cronometro_inicio = null, minutos = minutos + v_corrido, cortado_em = null where id = p_id;
  else
    raise exception 'Ação inválida.';
  end if;
end $$;

create or replace function public.laser_servico_cancelar(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tem_permissao('laser', 'criar') or tem_permissao('laser', 'editar')) then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  update laser_servicos set status = 'cancelado', cancelado_motivo = trim(p_motivo), cronometro_inicio = null where id = p_id and status in ('fila', 'cortando', 'cortado');
  if not found then raise exception 'Serviço não encontrado ou já fechado.'; end if;
end $$;

-- Fechamento: vários serviços cortados de um cliente. Mínimo de 1 h por serviço. Material nosso: kg × R$/kg do material.
create or replace function public.laser_fechar_pacote(p_ids uuid[], p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c laser_clientes; v_val jsonb := p_dados->'valores'; v_kg jsonb := coalesce(p_dados->'kg', '{}'); s laser_servicos; v_pac uuid; v_rec uuid;
  v_n integer; v_cid uuid; v_min integer := 0; v_corte numeric := 0; v_mat numeric := 0; v_hora numeric; v_vkg numeric; v_kgs numeric; v_cob integer;
  v_extras numeric := coalesce(nullif(p_dados->>'extras', '')::numeric, 0); v_total numeric; v_nums text;
begin
  if not laser_pode_valores() then raise exception 'Só quem tem "Laser: aprovar" fecha o pacote do laser.'; end if;
  if p_ids is null or array_length(p_ids, 1) is null then raise exception 'Escolha os serviços.'; end if;
  if not laser_valores_validos(v_val) then raise exception 'Valores inválidos.'; end if;
  perform 1 from laser_servicos where id = any(p_ids) for update;
  if (select count(*) from laser_servicos where id = any(p_ids) and status = 'cortado' and pacote_id is null) <> array_length(p_ids, 1) then
    raise exception 'Só entram serviços cortados e ainda não fechados. Atualize a tela.';
  end if;
  select count(distinct cliente_id), min(cliente_id::text)::uuid into v_n, v_cid from laser_servicos where id = any(p_ids);
  if v_n <> 1 then raise exception 'O pacote é de um cliente só.'; end if;
  select * into c from laser_clientes where id = v_cid;
  if v_extras < 0 then raise exception 'Extras inválidos.'; end if;
  insert into laser_pacotes (cliente_id, cliente_nome, valores, minutos_cobrados, valor_corte, valor_total, extras, extras_descricao)
  values (v_cid, coalesce(nullif(c.razao_social, ''), c.nome), v_val, 0, 0, 1, v_extras, coalesce(p_dados->>'extras_descricao', '')) returning id into v_pac;
  for s in select * from laser_servicos where id = any(p_ids) order by numero loop
    v_hora := nullif(v_val->>s.tipo_corte, '')::numeric;
    if v_hora is null then raise exception 'Falta o valor da hora de %.', case s.tipo_corte when 'inox_sem' then 'inox sem nitrogênio' when 'inox_n2' then 'inox com nitrogênio'
      when 'carbono_sem' then 'carbono sem oxigênio' else 'carbono com oxigênio' end; end if;
    if s.minutos < 1 then raise exception 'O serviço % está sem tempo de corte.', s.numero; end if;
    v_cob := greatest(60, s.minutos);
    v_kgs := coalesce(nullif(v_kg->>s.id::text, '')::numeric, 0);
    v_vkg := case when s.material_nosso then nullif(v_val->>(case when s.tipo_corte like 'inox%' then 'kg_inox' else 'kg_carbono' end), '')::numeric else 0 end;
    if s.material_nosso and (v_kgs <= 0 or v_vkg is null) then raise exception 'O serviço % usa material nosso: informe os kg e o valor do kg.', s.numero; end if;
    insert into laser_pacote_itens (pacote_id, servico_id, minutos, minutos_cobrados, valor_hora, kg, valor_kg, valor)
    values (v_pac, s.id, s.minutos, v_cob, v_hora, v_kgs, coalesce(v_vkg, 0), round(v_cob / 60.0 * v_hora + v_kgs * coalesce(v_vkg, 0), 2));
    v_min := v_min + v_cob; v_corte := v_corte + round(v_cob / 60.0 * v_hora, 2); v_mat := v_mat + round(v_kgs * coalesce(v_vkg, 0), 2);
  end loop;
  v_total := round(v_corte + v_mat + v_extras, 2);
  if v_total <= 0 then raise exception 'O pacote ficou sem valor.'; end if;
  select string_agg(numero, ', ' order by numero) into v_nums from laser_servicos where id = any(p_ids);
  insert into fin_receber (origem, empresa_id, cliente_nome, cliente_cnpj, titulo, pedido_cliente, valor_total, prazo_dias)
  values ('avulso', null, coalesce(nullif(c.razao_social, ''), c.nome), c.documento,
    left('Corte a laser: ' || num_br(round(v_min / 60.0, 2)) || 'h' || case when v_mat > 0 then ' + material R$ ' || reais(v_mat) else '' end || ' (serviços ' || v_nums || ')'
      || case when v_extras > 0 then ' + ' || coalesce(nullif(trim(p_dados->>'extras_descricao'), ''), 'extras') || ' R$ ' || reais(v_extras) else '' end, 500),
    coalesce(p_dados->>'pedido_cliente', ''), v_total, c.prazo_dias)
  returning id into v_rec;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  values (v_rec, 'criado', 'Pacote do laser fechado (' || array_length(p_ids, 1) || ' serviço(s))', jsonb_build_object('valor', v_total, 'minutos', v_min));
  update laser_pacotes set minutos_cobrados = v_min, valor_corte = v_corte, valor_material = v_mat, valor_total = v_total, receber_id = v_rec where id = v_pac;
  update laser_servicos set status = 'fechado', pacote_id = v_pac where id = any(p_ids);
  if coalesce((p_dados->>'guardar_valores')::boolean, true) then
    insert into laser_cliente_precos (cliente_id, valores) values (v_cid, v_val)
    on conflict (cliente_id) do update set valores = excluded.valores, atualizado_por = auth.uid(), atualizado_em = now();
  end if;
  return v_pac;
end $$;

create or replace function public.laser_reabrir_pacote(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p laser_pacotes; r fin_receber;
begin
  if not laser_pode_valores() then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  select * into p from laser_pacotes where id = p_id for update;
  if not found or p.reaberto_em is not null then raise exception 'Pacote não encontrado ou já reaberto.'; end if;
  if p.receber_id is not null then
    select * into r from fin_receber where id = p.receber_id for update;
    if exists (select 1 from fin_notas n where n.receber_id = r.id and n.status <> 'cancelada') then
      raise exception 'Este pacote já tem NF pedida ou emitida. Cancele a NF no Financeiro antes de reabrir.';
    end if;
    if r.status = 'concluido' then raise exception 'Este pacote já foi pago.'; end if;
    if r.status <> 'cancelado' then
      update fin_receber set status = 'cancelado', cancelado_motivo = 'Pacote do laser reaberto: ' || trim(p_motivo) where id = r.id;
      insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
      values (r.id, 'cancelado', 'Pacote do laser reaberto: ' || trim(p_motivo), jsonb_build_object('pacote_id', p.id));
    end if;
  end if;
  update laser_pacotes set reaberto_em = now(), reaberto_por = auth.uid(), reaberto_motivo = trim(p_motivo) where id = p.id;
  update laser_servicos set status = 'cortado', pacote_id = null where pacote_id = p.id and status = 'fechado';
end $$;

create or replace function public.laser_pacotes_listar()
returns table (id uuid, cliente_id uuid, cliente_nome text, valores jsonb, minutos_cobrados integer, valor_corte numeric, valor_material numeric,
  extras numeric, extras_descricao text, valor_total numeric, criado_em timestamptz, criado_por_nome text, receber_id uuid, situacao text, servicos integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.cliente_id, p.cliente_nome, p.valores, p.minutos_cobrados, p.valor_corte, p.valor_material, p.extras, p.extras_descricao, p.valor_total,
    p.criado_em, u.nome, p.receber_id,
    case when p.reaberto_em is not null then 'Reaberto'
         when r.status = 'cancelado' then 'Cancelado no Financeiro'
         when r.status = 'concluido' then 'Pago'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'emitida') then 'NF emitida'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'solicitada') then 'NF pedida ao escritório'
         else 'Aguardando NF' end,
    (select count(*)::integer from laser_pacote_itens i where i.pacote_id = p.id)
  from laser_pacotes p
  left join fin_receber r on r.id = p.receber_id
  left join usuarios u on u.id = p.criado_por
  where laser_pode_valores() or tem_permissao('financeiro', 'ler')
  order by p.criado_em desc;
$$;

revoke execute on function public.laser_pode_valores(), public.laser_cliente_salvar(jsonb), public.laser_orcamento_salvar(jsonb), public.laser_orcamento_status(uuid, text),
  public.laser_salvar_modelo(jsonb), public.laser_servico_salvar(jsonb), public.laser_servico_arquivo(uuid, text, text), public.laser_servico_tempo(uuid, text, integer),
  public.laser_servico_cancelar(uuid, text), public.laser_fechar_pacote(uuid[], jsonb), public.laser_reabrir_pacote(uuid, text), public.laser_pacotes_listar() from public, anon;
grant execute on function public.laser_pode_valores(), public.laser_cliente_salvar(jsonb), public.laser_orcamento_salvar(jsonb), public.laser_orcamento_status(uuid, text),
  public.laser_salvar_modelo(jsonb), public.laser_servico_salvar(jsonb), public.laser_servico_arquivo(uuid, text, text), public.laser_servico_tempo(uuid, text, integer),
  public.laser_servico_cancelar(uuid, text), public.laser_fechar_pacote(uuid[], jsonb), public.laser_reabrir_pacote(uuid, text), public.laser_pacotes_listar() to authenticated;

-- Valores do laser: Gabriel, Pedro, Caio e Guilherme (Fabiano quando tiver login).
insert into public.usuario_permissoes (usuario_id, permissao_id, concedida)
select u.id, pm.id, true from usuarios u join permissoes pm on pm.modulo = 'laser' and pm.acao = 'aprovar'
where u.id in ('5e556bb6-6823-48b0-8056-0f00f8f037bb', 'c626980d-7ab3-40f0-a146-b12fbdae6452', '12408bbf-acf7-4220-ab99-30063184c95b', 'c1ba772a-9ddf-4825-a266-aa86cf294850')
on conflict (usuario_id, permissao_id) do update set concedida = true;
