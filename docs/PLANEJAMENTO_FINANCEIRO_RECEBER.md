# Planejamento: Financeiro → À receber e controle de NF (v1, 07/12/2026)

> **Situação:** aprovado pelo Gabriel em 07/12/2026 ("Pode sim") e implementado como decisão 147 (migrations 93 e 94). Publicado para teste.

Pedido do Gabriel (07/12/2026): dentro do Financeiro, uma parte "À receber" com todos os pedidos aprovados; clicar no pedido e emitir a NF dele; NF parcial, que vai tirando do "à receber" e levando para "recebido"; controle de todas as NF. Escolha dele: **opção 1 agora** (o ERP prepara a mensagem, o escritório emite, ele anexa a NF no ERP) e **opção 2 no futuro** (o ERP emite sozinho). Este documento é só o planejamento; nada é feito antes da aprovação.

Base usada: a NFS-e nº 13 anexada (Gelita, pedido 1.063.676, parcial do Lavador de Caixas), as decisões 2, 12 e 22 (faturamento por finalização ou por marcos; Finalizado, Emitido NF e Pago movidos pelo Financeiro) e o que já existe no banco: 7 propostas aprovadas, cada uma com o registro de aprovação (forma, nº do documento, valor aprovado e comprovante).

## 1. Como funciona em outras empresas

Nos ERPs de prestadoras de serviço o caminho costuma ser o mesmo:

1. **Pedido/contrato aprovado** vira um saldo "a faturar".
2. **Faturamento (medição):** a empresa escolhe quanto faturar agora (tudo, uma porcentagem ou um valor). Isso gera a NF.
3. **Emissão da NF:** ou o próprio ERP emite (integração com a prefeitura ou com o Emissor Nacional, com certificado digital A1), ou o contador emite e a empresa só registra a nota.
4. **Título a receber:** cada NF vira uma conta a receber com vencimento e **valor líquido** (valor da nota menos as retenções, como o ISS retido pelo cliente).
5. **Baixa:** quando o dinheiro cai, alguém dá baixa (ou o banco faz isso sozinho por boleto/extrato). A conta vai para "recebido".
6. **Controle:** lista de todas as NF com número, cliente, valores, situação (emitida, cancelada, recebida), PDF e XML.

## 2. Como fica na Fabriaço (opção 1)

### 2.1 Fluxo

```
Vendas: proposta aprovada (com valor aprovado e nº do pedido do cliente)
          │ (automático)
          ▼
Financeiro → À receber: pedido com Total aprovado · Já faturado · Saldo a faturar
          │  "Faturar" (total, % ou valor; descrição; vencimento)
          ▼
NF solicitada ── o ERP monta a mensagem ──► você copia e manda no grupo do escritório
          │  o escritório devolve o PDF no grupo
          ▼
Anexar a NF no ERP ── o ERP lê o PDF e preenche nº, chave, valores e retenções (você confere)
          ▼
NF emitida = conta a receber (valor líquido, vencimento) → A receber → Vence em breve → Vencida
          │  "Dar baixa" (data, valor, comprovante; pode ser parcial)
          ▼
Recebido
```

### 2.2 Telas (abas novas no Financeiro)

1. **À receber (pedidos):** um cartão ou linha por pedido aprovado: cliente, código da proposta, nº do pedido do cliente, **total aprovado, já faturado, saldo a faturar, recebido**, e uma barra de progresso. Filtro por cliente e por situação. Pedido 100% faturado e recebido sai da lista principal (fica em "Concluídos").
2. **Pedido (ao clicar):** os dados acima, as NF já emitidas desse pedido, o que falta receber de cada uma, e o botão **"Faturar"**.
3. **Faturar (janela):** escolher **total do saldo, porcentagem ou valor**; descrição do serviço (vem pronta: "PEDIDO 1.063.676 · SERVIÇO PRESTADO · Parcial Lavador de Caixas", editável); vencimento; observação. Ao salvar, aparece a **mensagem pronta** com botão "Copiar" e "Abrir no WhatsApp". Exemplo com os dados da nota 13 (o código da proposta e os totais entre colchetes vêm do pedido):

   > **Emitir NFS-e – Fabriaço**
   > Tomador: GELITA DO BRASIL LTDA. – CNPJ 12.199.337/0014-73
   > Pedido: 1.063.676 (proposta [código])
   > Descrição: SERVIÇO PRESTADO Parcial Lavador de Caixas
   > Valor: R$ 201.516,53 (parcial; total do pedido R$ [total], já faturado R$ [faturado])
   > Vencimento: 02/01/2027
   > Dados bancários: BANCO SINCCRED – AG 0718 – C/C 13019-5 (como está na nota)

4. **Anexar NF:** você envia o PDF que o escritório mandou. O ERP lê o próprio PDF (a DANFSe do Emissor Nacional tem texto) e preenche número, chave de acesso, data, valor do serviço, ISS retido e **valor líquido**. Se algo não bater com o que foi solicitado (ex.: valor diferente), avisa antes de salvar. Dá para anexar também o XML, se o escritório mandar.
5. **Notas fiscais (controle de todas as NF):** lista com nº, data, cliente, pedido, valor, retenções, líquido, vencimento e situação (**solicitada, emitida, recebida, parcialmente recebida, vencida, cancelada**); filtro por mês, cliente e situação; total do mês emitido e recebido; abrir o PDF.
6. **Painel do Financeiro:** novos cartões "Saldo a faturar", "A receber", "Recebimentos vencidos" e "Recebido no mês"; o sino passa a avisar recebimentos vencendo e NF solicitada há mais de X dias sem retorno do escritório.

### 2.3 Regras

- **Base do à receber:** o valor aprovado na aprovação da proposta (já existe). Se a proposta ganhar revisão aprovada depois, o total do pedido muda e o histórico registra.
- **Nada passa do saldo:** a soma das NF (não canceladas) de um pedido não pode passar do total aprovado, a não ser com motivo (aditivo).
- **Retenção:** a conta a receber usa o **valor líquido** (na nota 13: R$ 201.516,53 − ISS 5% R$ 10.075,83 = R$ 191.440,70). O valor que vale é o lido da nota.
- **NF cancelada:** marca a nota como cancelada com motivo; o valor volta para o saldo a faturar. Nada é apagado.
- **Baixa parcial:** pode receber em partes; a nota fica "parcialmente recebida" até fechar.
- **Kanban de Vendas (decisões 12 e 22) se move sozinho:** quando a soma das NF chegar ao total aprovado o cartão vai para **Emitido NF**; quando tudo for recebido vai para **Pago**. Com NF parcial, o cartão fica onde está e mostra "faturado 34%".
- **Marcos do kick-off (decisão 2):** se o kick-off tiver marcos (descrição e %), o "Faturar" sugere o próximo marco.
- **Histórico e auditoria** de cada passo (solicitada, mensagem copiada, NF anexada, baixa, cancelamento), com quem e quando.

### 2.4 Permissões

- `financeiro.ler` vê; `financeiro.editar` fatura, anexa NF e dá baixa; `financeiro.critica` cancela NF e estorna baixa.
- Vendas continua vendo só a situação no Kanban (faturado %, Emitido NF, Pago), sem valores recebidos.

### 2.5 Dados (resumo)

- `fin_receber`: um por proposta aprovada (proposta, cliente, nº do pedido do cliente, total aprovado, situação). Criado sozinho quando a proposta é aprovada; as 7 aprovadas de hoje entram na criação.
- `fin_notas`: cada NF (pedido, situação, descrição, valor do serviço, retenções ISS e federais, valor líquido, vencimento, nº, chave de acesso, data de emissão, PDF e XML no bucket privado `financeiro`, motivo de cancelamento) **e os campos que a opção 2 vai precisar** (abaixo).
- `fin_recebimentos`: baixas (nota, data, valor, forma, comprovante; estorno com motivo).
- `clientes_faturamento` (por empresa): retém ISS (sim/não e alíquota), prazo padrão de pagamento em dias, e-mail para NF.
- `configuracoes`: dados bancários da Fabriaço para a mensagem e o modelo da mensagem.

## 3. Opção 2 (futuro): o ERP emite sozinho

A nota de hoje é **NFS-e do Emissor Nacional** (padrão nacional, Mococa aderiu). Para o ERP emitir:

- **Caminho:** a API do Emissor Nacional (Sefin Nacional) recebe uma **DPS** assinada com o **certificado digital A1** da empresa e devolve a NFS-e. Dá para ir direto ou por um intermediário pago (que guarda o certificado e simplifica), escolha a fazer na época.
- **O que já fica pronto agora:** a NF solicitada guarda exatamente os dados de uma DPS (tomador com CNPJ e endereço, código de tributação 14.06.01, descrição, valor, ISS retido e alíquota, competência, série e nº da DPS, regime Simples Nacional) e um campo "origem" (escritório ou ERP). Quando a opção 2 vier, o botão "Faturar" passa a **enviar** em vez de montar a mensagem; o resto (controle, à receber, baixa) não muda.
- **Precisará de:** certificado A1 (arquivo + senha guardados só no servidor, nunca no navegador), conferência com o escritório das regras de tributação, e testes no ambiente de homologação do Emissor Nacional.

## 4. Fora desta entrega

Boleto e conciliação bancária automática, NF de produto (NF-e de venda de material), emissão direta (opção 2), despesas avulsas e fluxo de caixa (entrega 3 do `docs/PLANEJAMENTO_FINANCEIRO.md`).

## 5. Perguntas para o Gabriel

1. **Nº do pedido do cliente:** uso o "nº do documento" da aprovação da proposta (ex.: PC 1.063.676)? Se a aprovação foi por e-mail ou WhatsApp sem nº, dá para preencher depois na tela do pedido. *Recomendo assim.*
2. **ISS retido:** é sempre 5% retido pelo cliente, ou depende do cliente? *Recomendo um cadastro por cliente (padrão: retém 5%) e o valor da nota anexada sempre prevalece.*
3. **Vencimento:** cada cliente tem um prazo padrão (ex.: 28 dias)? *Recomendo prazo padrão por cliente, editável em cada faturamento.*
4. **Kanban de Vendas automático:** posso mover para "Emitido NF" quando o pedido estiver 100% faturado e para "Pago" quando estiver 100% recebido (com NF parcial, o cartão mostra a porcentagem)?
5. **NF sem proposta no ERP:** existe faturamento de serviço que não passou por proposta (ex.: pedidos antigos ou serviços pequenos)? Se sim, incluo "Faturamento avulso" com cliente e valor digitados.
6. **Ler o PDF da NF:** posso preencher os dados da nota automaticamente a partir do PDF anexado (você confere antes de salvar)?
7. **Quem usa:** você e o Fabiano? O escritório não acessa o ERP, certo?

### Respostas do Gabriel (07/12/2026)

1. Não ficou clara; reexplicada (o nº do pedido de compra que o cliente manda, ex.: "PEDIDO 1.063.676" da Gelita, vem do campo "nº do documento" da aprovação). Resposta: "Pode sim".
2. ISS retido muda por cliente: cadastro por cliente, e o valor da nota anexada prevalece.
3. Prazo de pagamento depende do pedido e deve ser preenchido em **Vendas**: campo "Prazo de pagamento" na janela de aprovação da proposta (ajuste pequeno em Vendas), que o Faturar usa como sugestão.
4. Kanban de Vendas automático: sim.
5. Existe faturamento sem proposta, às vezes pequeno: incluir "Faturamento avulso" (cliente e valor digitados) que pode sair como NF (mensagem ao escritório) ou como **recibo simples** gerado em PDF pelo ERP.
6. Ler o PDF da NF automaticamente: sim.
7. Só Gabriel e Fabiano por enquanto.

## 9. Segunda rodada (08/12/2026): envio da NF ao cliente e material comprado pelo cliente (aprovado e feito, decisão 154)

Já feito sem esperar (decisão 153): mensagem no modelo do Gabriel e ISS decidido pelo escritório.

### 9.1 Alerta de envio da NF ao cliente
Pedido: "a Gelita pede para anexar no sistema deles, a Symrise pede para enviar por email, e etc, tem que ter um alerta para se foi feito isso".
- No "Faturamento do cliente": **como enviar a NF**: portal do cliente (link), e-mail (endereços) ou outro, com um texto de instrução (ex.: "anexar no portal com o nº do pedido").
- Quando a NF é anexada, ela fica com a pendência **"Enviar ao cliente"**, mostrando a instrução do cliente.
- A pendência aparece no sino do Financeiro, no painel (cartão "NF a enviar ao cliente"), na página do pedido e na lista de notas (filtro).
- Botão **"Marcar como enviada"**: data, quem fez, observação e comprovante opcional (print do portal ou do e-mail). Fica no histórico.
- Para e-mail, um botão abre o e-mail já preenchido (destinatário, assunto com nº da NF e pedido); o PDF é anexado à mão. Enviar direto pelo ERP fica para depois.
- Migration nova: colunas de envio no cadastro do cliente e na nota.

### 9.2 Material comprado pelo cliente
Pedido: "fechamos o pedido por 300mil e o cliente vai comprar o material pra gente, por exemplo, 100mil... vamos receber somente 200mil".
- No pedido a receber, um quadro **"Material fornecido pelo cliente"** com uma ou mais linhas: descrição, valor e referência (NF ou pedido do fornecedor). Pode ser lançado a qualquer momento, inclusive depois de faturar parte.
- **Valor a faturar = valor aprovado − material do cliente** (300 − 100 = 200). O saldo, o % faturado, o Kanban de Vendas (Emitido NF / Pago) e o selo de Vendas passam a usar esse valor. O valor aprovado da proposta não muda.
- Não deixa o material passar do que ainda não foi faturado; lançar e desfazer exigem motivo e ficam no histórico e na auditoria.
- Migration nova: tabela de abatimentos ligada ao pedido e ajuste de `fin_receber_sync` e `fin_faturar`.

### Perguntas
1. O material do cliente costuma ser conhecido já na aprovação (dá para pôr na janela de aprovação em Vendas) ou só aparece depois? Proposta: lançar no Financeiro, a qualquer momento.
2. O envio da NF ao cliente é sempre você ou o Fabiano, ou o escritório às vezes manda direto (aí a pendência não faz sentido para aquele cliente)?

### Respostas do Gabriel (08/12/2026)
1. "Pode ser definido na negociação com o cliente em vendas, mas o valor que vai ser gasto e só depois quando compras fazer a compra (aconselho deixar para o financeiro fazer esse controle, ele tira do saldo à receber o valor do material, pode até anexar a NF do fornecedor e isso ficar salvo)". Feito assim: lançamento no Financeiro com a NF do fornecedor.
2. "Vamos deixar que só eu mando para o cliente, tanto no sistema deles, tanto no email (pode até criar um email automatico para enviar no email)". Feito o e-mail pronto (abre no programa de e-mail); envio automático depende de uma conta de e-mail de envio, para depois.

