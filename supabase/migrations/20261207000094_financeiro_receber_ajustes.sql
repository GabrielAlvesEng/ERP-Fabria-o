-- À receber (decisão 147): valores das mensagens de erro em reais (1.234,56) e dados bancários da mensagem ao escritório
-- editáveis por quem tem financeiro.editar (configuracoes só aceita escrita da Administração).

create or replace function public.reais(p numeric) returns text
language sql immutable as $$
  select translate(to_char(coalesce(p, 0), 'FM999,999,999,990.00'), ',.', '.,')
$$;

create or replace function public.fin_definir_dados_bancarios(p_texto text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  insert into configuracoes (chave, valor, atualizado_em) values ('financeiro_dados_bancarios', to_jsonb(trim(coalesce(p_texto, ''))), now())
  on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();
end $$;
revoke all on function public.fin_definir_dados_bancarios(text) from public, anon;
grant execute on function public.fin_definir_dados_bancarios(text) to authenticated;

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
    raise exception 'O valor passa do saldo a faturar (R$ %). Informe o motivo (ex.: aditivo).', reais(r.valor_total - v_ja);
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

create or replace function public.fin_registrar_recebimento(p_nota uuid, p_data date, p_valor numeric, p_forma text, p_comprovante text, p_obs text)
returns uuid language plpgsql security definer set search_path = public as $$
declare n fin_notas; v_id uuid;
begin
  if not tem_permissao('financeiro', 'editar') then raise exception 'Sem permissão.'; end if;
  select * into n from fin_notas where id = p_nota for update;
  if not found or n.status <> 'emitida' then raise exception 'Só nota emitida recebe baixa.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe o valor recebido.'; end if;
  if n.recebido + p_valor > n.valor_liquido + 0.005 then
    raise exception 'O valor passa do que falta receber (R$ %).', reais(n.valor_liquido - n.recebido);
  end if;
  insert into fin_recebimentos (nota_id, data, valor, forma, comprovante_caminho, observacao)
  values (p_nota, coalesce(p_data, ano_atual_data()), round(p_valor, 2), coalesce(nullif(p_forma, ''), 'transferencia'), nullif(p_comprovante, ''), coalesce(p_obs, ''))
  returning id into v_id;
  perform fin_nota_recalcular(p_nota);
  insert into fin_receber_eventos (receber_id, nota_id, tipo, descricao, dados)
  values (n.receber_id, p_nota, 'recebimento', 'Recebimento lançado ' || case when n.tipo = 'recibo' then 'no recibo ' else 'na NF ' end || n.numero,
    jsonb_build_object('valor', p_valor, 'data', p_data, 'forma', p_forma));
  perform fin_receber_sync(n.receber_id);
  return v_id;
end $$;
