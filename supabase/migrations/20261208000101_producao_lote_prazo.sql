-- Decisão 155 (08/12/2026): prazo no lote (não por peça) e excluir lote aberto com as peças.
-- Gabriel: "Na linha não precisa de descrição e nem prazo (Prazo pode ser no total do lote)"; "Tem que ter um jeito de apagar o lote ainda em rascunho".
alter table public.prod_lotes add column prazo date;

-- Nome e prazo do lote. O prazo é copiado para as peças do lote (a fila do operador ordena por ele).
create or replace function public.prod_salvar_lote(p_lote uuid, p_nome text, p_prazo date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_nome, ''))) = 0 then raise exception 'Dê um nome ao lote.'; end if;
  update prod_lotes set nome = trim(p_nome), prazo = p_prazo where id = p_lote and excluido_em is null;
  if not found then raise exception 'Lote não encontrado.'; end if;
  update prod_pecas set necessario_em = p_prazo where lote_id = p_lote and excluido_em is null and destino = 'interno';
end $$;

-- Excluir lote aberto: as peças dele (ainda em rascunho) são excluídas junto (exclusão lógica).
create or replace function public.prod_excluir_lote(p_lote uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('engenharia', 'editar') then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from prod_lotes where id = p_lote and status = 'aberto' and excluido_em is null) then
    raise exception 'Só dá para excluir lote que ainda não foi enviado.';
  end if;
  if exists (select 1 from prod_pecas where lote_id = p_lote and excluido_em is null and destino = 'terceiro') then
    raise exception 'O lote tem peça terceirizada (já foi para Compras).';
  end if;
  update prod_pecas set excluido_em = now() where lote_id = p_lote and excluido_em is null;
  update prod_lotes set excluido_em = now() where id = p_lote;
end $$;

revoke execute on function public.prod_salvar_lote(uuid, text, date) from public, anon;
grant execute on function public.prod_salvar_lote(uuid, text, date) to authenticated;
