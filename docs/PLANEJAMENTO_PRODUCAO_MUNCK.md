# Planejamento: ajustes gerais, Vendas e as páginas Munck, Laser, Dobra e Usinagem

Versão 6, 08/12/2026 (com as respostas do Gabriel). **Só planejamento: nada foi implementado.** Depois da sua aprovação, cada parte vira uma decisão (a partir da 148) e vai para a main.

---

## 1. Ajustes gerais (menu)

Hoje o menu tem dois grupos. Fica assim:

| Módulos operacionais | Módulos administrativos (coisas de cada um) |
|---|---|
| Vendas | Ponto |
| Engenharia | Tarefas |
| Compras | Agenda |
| Almoxarifado | Comunicação |
| **Munck** (novo) | Administração (só para quem administra o sistema) |
| **Laser** (novo) | |
| **Dobra** (novo) | |
| **Usinagem** (novo) | |
| **RH** (sai do administrativo) | |
| **Financeiro** (sai do administrativo) | |

Cada pessoa continua vendo só o que a permissão dela libera. O operador do laser, por exemplo, pode ver só "Laser" e os módulos pessoais.

## 2. Vendas

**2.1 Reprovado → Aprovado.** Hoje uma proposta reprovada só pode voltar para "À enviar". Passa a poder ir direto para "Aprovado" (arrastando no Kanban ou pelo botão). Abre a **mesma tela de aprovação**: nº do pedido, valor aprovado, prazo de pagamento, comprovante e opções escolhidas. O motivo da reprovação continua no histórico da proposta, com a data em que ela foi aprovada depois. Ela entra no À receber do Financeiro como qualquer aprovada.

**2.2 Ordem das abas.** Fica: Dashboard, **Propostas**, Empresas, Contatos, Vendedores.

---

## 3. Munck (página nova)

A página tem 3 abas: **Agenda**, **Apontamentos** e **Fechamento**.

### 3.1 Agenda do munck
- Calendário do mês (igual ao da Agenda que já existe) só com os serviços do munck.
- "Novo agendamento": cliente (da lista de Empresas de Vendas), local/endereço, dia, hora prevista, operador, caminhão (da Frota, tipo munck), o que vai ser feito e observações.
- O agendamento também aparece na **Agenda pessoal do operador**, com os lembretes que já existem (véspera às 16:30 e de hora em hora).
- Aviso de choque: se o mesmo caminhão ou operador já tem serviço no mesmo dia/hora, o sistema avisa.

### 3.2 Apontamento em campo (no celular)
O operador abre o ERP no celular (o ERP já funciona como aplicativo instalado na tela inicial, igual ao Ponto) e preenche:
- serviço do dia (escolhe um agendado ou cria um sem agendamento);
- cliente, local, hora de início, hora de fim, intervalo (horas trabalhadas calculadas sozinhas, e dá para ajustar);
- o que foi feito e fotos (opcional);
- **nome do responsável do cliente** e **assinatura com o dedo na tela**. Isso funciona no navegador do celular, sem instalar nada.

**Sem sinal na obra (resposta à pergunta 3):** o ERP no celular passa a funcionar sem internet só nessa tela.
- O operador abre o ERP **uma vez com sinal** (no dia ou na véspera). O celular guarda o login, os clientes e os serviços agendados dele.
- Na obra, sem sinal, ele preenche tudo e o cliente assina normalmente. O apontamento fica **guardado no celular** com a marca "Aguardando envio".
- Quando o celular pega sinal de novo (4G ou Wi-Fi), o ERP **envia sozinho**, ou ele toca em "Enviar agora". Aí vira "Enviado".
- A assinatura e a hora gravadas são as do momento em que o cliente assinou, não as do envio.
- Cuidados: não pode desinstalar o app nem limpar os dados do navegador antes de enviar. Se tiver algo pendente, o ERP mostra um aviso vermelho no topo.

Depois de assinado, o apontamento fica travado (só a Administração corrige, e a correção fica no histórico). Dá para gerar um PDF simples do apontamento com a assinatura, para mandar ao cliente se precisar.

### 3.3 Fechamento do pacote (controle por cliente)
- Cada cliente tem o **seu valor da hora de munck** (cadastrado em Empresas ou no próprio Munck). Não há hora mínima por dia.
- Lista por cliente das horas **ainda não fechadas**. Ex.: Gelita: 8h (seg) + 4h (qua) + 6h (sáb) = **18h**.
- "Fechar pacote": marca os apontamentos, mostra o total de horas × valor da hora (ex.: 18h × R$ 300 = **R$ 5.400**) e pode somar extras (deslocamento, mobilização).
- Ao confirmar, o pacote vai para o **Financeiro → À receber** como um **faturamento avulso** (isso já existe desde a decisão 147), com a descrição pronta ("Serviço de munck: 18h, dias 01, 03 e 06/12") e os apontamentos assinados anexados. Daí o Financeiro segue o fluxo de sempre: mensagem para o escritório, NF, baixa.
- O pacote fechado mostra a situação que vem do Financeiro: Aguardando NF, NF emitida, Pago.

## 4. Laser (página nova)

### 4.1 O que a Engenharia faz
Dentro do projeto da Engenharia entra uma aba nova: **Peças de produção**, com três listas **independentes**: Laser, Dobra e Usinagem. O ERP **não liga** uma lista à outra por enquanto (não controla se a peça já foi cortada antes de dobrar ou usinar).
- Na lista **Laser**, a Engenharia arrasta os **DXF/IGES** (vários de uma vez) e preenche: código/nome, material, espessura, **chapa ou tubo**, quantidade, prioridade e data necessária. Depois clica em **"Liberar para o laser"**.
- Na lista **Dobra**, arrasta os **PDF**, preenche código/nome, material, espessura, quantidade e prazo, e clica em **"Liberar para dobra"**.
- Na lista **Usinagem**, arrasta os **PDF**, preenche código/nome, material, quantidade e prazo, e clica em **"Liberar para usinagem"**.
- A mesma peça pode estar nas três listas, mas cada uma anda sozinha.

### 4.2 O que o operador do laser vê
Uma lista com todos os cortes pendentes, com as colunas: projeto, peça, material, espessura, chapa/tubo, quantidade, prazo, arquivo.
- Filtros e agrupamento por **material + espessura** (para ele juntar o que corta na mesma chapa) ou por projeto.
- Botão para **baixar o arquivo** de cada peça e "Baixar todos" de um grupo (sai um .zip com os DXF/IGES).
- Botão **"Cortado"** em cada peça ou em várias de uma vez. Fica registrado quem marcou e quando.
- Abas: Pendentes e Cortados (histórico).

### 4.3 Peça que precisa ser terceirizada
O laser e a dobradeira são da Fabriaço, mas há peças que não dá para fazer em casa (ex.: chapa de 1" no laser, dobra de 3/16"). **Quem decide é a Engenharia, na hora de liberar:**
- Por padrão, toda peça liberada vai para a **fabricação interna** (fila do Laser, da Dobra ou da Usinagem).
- Se a Engenharia vê que não corta ou não dobra, clica no botão **"Terceirizar"** na peça . A peça não entra na fila do operador e vai direto para **Compras orçar**, como uma solicitação de serviço (Corte a laser, Dobra ou Usinagem) com o arquivo e os dados da peça anexados. Daí Compras cota e emite a OC como hoje.
- Se o operador perceber depois que não consegue fazer, ele clica em **"Devolver para a Engenharia"** com o motivo, e a Engenharia decide se terceiriza.
- Quando o Almoxarifado recebe a peça do fornecedor, ela fica como **"Feita por terceiro"**, e o projeto conta isso no andamento igual às feitas em casa. As três páginas mostram uma aba "Terceiros" só para consulta.

## 5. Dobra (página nova)

- A Engenharia sobe o **PDF do desenho** na lista Dobra da aba "Peças de produção" e clica em **"Liberar para dobra"**.
- O operador da dobra vê a lista das peças com dobra, **agrupada por espessura e por projeto**, com o PDF para abrir no celular/tablet.
- Botão **"Dobrado"** quando terminar (com quantidade parcial). Abas Pendentes, Dobrados e Terceiros.

## 5A. Usinagem (página nova)

Funciona igual à Dobra:
- A Engenharia sobe o **PDF do desenho de usinagem** na lista Usinagem da aba "Peças de produção" e clica em **"Liberar para usinagem"** (ou em "Terceirizar", que manda para Compras orçar, como no laser e na dobra).
- O operador da usinagem vê a lista **agrupada por projeto**, com as colunas peça, material, quantidade, prazo e o PDF para abrir.
- Botão **"Usinado"** (com quantidade parcial). Abas Pendentes, Usinados e Terceiros.

## 6. Como as páginas conversam com o resto

- **Engenharia:** o projeto passa a mostrar quanto já foi cortado, dobrado e usinado (ex.: "Laser 12/20, Dobra 3/8, Usinagem 1/4").
- **Revisão de arquivo:** se a Engenharia trocar o DXF ou o PDF de uma peça já liberada, a peça volta para "pendente" com a marca **"Revisado"**, e o arquivo antigo fica guardado. Se já tinha sido cortada, o operador vê um aviso.
- **Permissões:** quatro permissões novas (munck, laser, dobra, usinagem), cadastradas no RH como as outras.

---

## 7. Perguntas para você (com a minha recomendação)

1. ~~Valor da hora~~ **Respondido:** muda por cliente.
2. ~~Hora mínima~~ **Respondido:** não existe mínimo por dia. Fica só o extra opcional "deslocamento" no fechamento, se precisar.
3. ~~Sem sinal~~ **Respondido:** pode acontecer. Solução no item 3.2.
4. **Respondido:** fecham o pacote do munck só Gabriel, Pedro e Fabiano por enquanto.
5. **Respondido:** o Munck é à parte, sem ligação com propostas. O fechamento sempre vira faturamento avulso no À receber.
6. ~~Próprios ou terceiros~~ **Respondido:** são da Fabriaço. A Engenharia decide na liberação se terceiriza (padrão: interno). Não precisa cadastrar limite das máquinas.
7. **Respondido:** sem integração com o SolidWorks por enquanto. Cadastro manual, com vários arquivos de uma vez.
8. **Respondido (mudou):** Laser, Dobra e Usinagem ficam independentes por enquanto. O ERP não controla se a peça foi cortada antes de dobrar ou usinar.
9. **Respondido:** pode marcar quantidade parcial. A peça só sai da lista quando completa.

## 8. Ordem sugerida de implementação

1. Ajustes gerais e Vendas (pequenos, saem juntos).
2. Laser + aba "Peças de produção" na Engenharia.
3. Dobra e Usinagem (reaproveitam quase tudo do Laser).
4. Munck (Agenda → Apontamento com assinatura → Fechamento no À receber).
