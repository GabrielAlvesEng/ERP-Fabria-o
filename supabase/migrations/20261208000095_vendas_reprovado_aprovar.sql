-- Decisão 148 (08/12/2026): Vendas, proposta Reprovada pode ir direto para Aprovado com a mesma tela de aprovação.
-- O registro da reprovação (proposta_reprovacoes) continua guardado.

create or replace function public.aprovar_proposta(p_id uuid, p_dados jsonb) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare v propostas; v_rev proposta_revisoes; v_de text; v_opcoes jsonb := coalesce(p_dados->'opcoes', '[]'); v_faltam text;
begin
  if not tem_permissao('vendas','aprovar') then raise exception 'Sem permissão para aprovar propostas.'; end if;
  select * into v from propostas where id = p_id and excluido_em is null for update;
  if not found then raise exception 'Proposta não encontrada.'; end if;
  -- Decisão 148: proposta reprovada também pode ser aprovada depois (o cliente voltou atrás); a reprovação fica no histórico.
  if v.status not in ('Enviados','Follow-up','Reprovado') then raise exception 'Só propostas enviadas ou reprovadas podem ser aprovadas.'; end if;
  if coalesce(p_dados->>'forma', '') = '' then raise exception 'Informe a forma de aprovação.'; end if;
  if coalesce(p_dados->>'comprovante_caminho', '') = '' then raise exception 'Anexe o comprovante da aprovação.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'vendas' and name = p_dados->>'comprovante_caminho') then
    raise exception 'Comprovante não encontrado no armazenamento.';
  end if;
  select * into v_rev from proposta_revisoes where proposta_id = v.id and numero = v.revisao_atual;
  -- Decisão 134: item com opções precisa da opção escolhida (uma das opções daquele item nesta revisão).
  if jsonb_typeof(v_opcoes) <> 'array' then raise exception 'Opções inválidas.'; end if;
  select string_agg(p.letra, ', ' order by p.letra) into v_faltam
    from custo_itens p
   where p.revisao_id = v_rev.id and p.opcao_de is null and exists (select 1 from custo_itens a where a.opcao_de = p.id)
     and not exists (select 1 from jsonb_array_elements(v_opcoes) e join custo_itens o on o.id = (e->>'opcao_id')::uuid
                      where o.id = p.id or o.opcao_de = p.id);
  if v_faltam is not null then raise exception 'Escolha a opção aprovada do item %.', v_faltam; end if;
  v_de := v.status;
  insert into proposta_aprovacoes (proposta_id, revisao_id, forma, numero_documento, data_aprovacao, valor_aprovado, comprovante_caminho, comprovante_nome, observacoes, opcoes)
  values (v.id, v_rev.id, p_dados->>'forma', coalesce(p_dados->>'numero_documento', ''),
    coalesce(nullif(p_dados->>'data_aprovacao', '')::date, ano_atual_data()),
    coalesce(nullif(p_dados->>'valor_aprovado', '')::numeric, v.valor), p_dados->>'comprovante_caminho',
    coalesce(p_dados->>'comprovante_nome', ''), coalesce(p_dados->>'observacoes', ''), v_opcoes);
  perform set_config('erp.rpc', 'on', true);
  update propostas set status = 'Aprovado', proximo_followup = null where id = v.id returning * into v;
  update contatos set classificacao = 'cliente', cliente_desde = coalesce(cliente_desde, ano_atual_data())
    where id = v.contato_id and classificacao = 'lead';
  perform registrar_evento(v.id, 'aprovacao', v_de, 'Aprovado', 'Aprovada por ' || (p_dados->>'forma') || '.'
    || case when v_de = 'Reprovado' then ' Estava reprovada.' else '' end);
  perform set_config('erp.rpc', 'off', true);
  return v;
end;
$$;

