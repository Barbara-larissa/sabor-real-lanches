/* Regras de pedidos e pagamentos (sem dependências externas, testáveis). */

// Preços de reserva para produtos sem configuração no cardapio.json
// (mesmos valores de src/data/cardapio.ts).
export const PRECOS_PADRAO = {
  "X-Burguer": 22, "X-Salada": 25, "X-Egg": 30, "X-Frango": 30,
  "X-Bacon ": 35, "X-Tudo da casa ": 50,
  "Dog Simples": 12, "Dog Duplo": 15, "Dog Presunto e Queijo": 18,
  "Dog Frango": 22, "Dog Bacon": 24, "Dog Frango e Bacon ": 35,
};

const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira",
  "Quinta-feira", "Sexta-feira", "Sábado"];

export function diaDaSemanaBrasil(data = new Date()) {
  const nome = new Intl.DateTimeFormat("en-US", {
    weekday: "short", timeZone: "America/Sao_Paulo",
  }).format(data);
  const idx = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
  return DIAS[idx];
}

/** Preço oficial de um produto, decidido no servidor. null = não vendável. */
export function precoOficial(nome, cardapio, dia) {
  const config = cardapio[nome];
  if (!config) return PRECOS_PADRAO[nome] ?? null;
  if (config.disponivel === false) return null;
  const promo = config.promocaoDoDia === true && config.diaPromocao === dia &&
    typeof config.precoPromocional === "number" && config.precoPromocional > 0;
  return promo ? config.precoPromocional : config.preco;
}

/** Mesma fórmula do site: R$ 5 + (dois últimos dígitos do CEP % 8). */
export function taxaEntregaPorCep(cep) {
  const digitos = String(cep || "").replace(/\D/g, "");
  if (digitos.length !== 8) return null;
  return 5 + ((Number(digitos.slice(-2)) || 0) % 8);
}

const arred = (v) => Math.round(v * 100) / 100;

/**
 * Monta os itens com preços do servidor. Ignora o preço do navegador.
 * Lança erro em produto desconhecido, indisponível ou quantidade inválida.
 */
export function montarItensPedido(itensNavegador, cliente, cardapio, dia) {
  if (!Array.isArray(itensNavegador) || itensNavegador.length === 0) {
    throw new Error("Nenhum item enviado no carrinho.");
  }
  const items = [];
  for (const item of itensNavegador) {
    const nome = String(item?.name ?? "");
    if (nome === "Taxa de Entrega") continue; // recalculada abaixo
    const qtd = Number(item?.quantity);
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
      throw new Error(`Quantidade inválida para ${nome}.`);
    }
    const preco = precoOficial(nome, cardapio, dia);
    if (preco === null) throw new Error(`Produto indisponível: ${nome}.`);
    items.push({ title: nome, quantity: qtd, unit_price: preco, currency_id: "BRL" });
  }
  if (items.length === 0) throw new Error("Nenhum item enviado no carrinho.");

  const cep = (String(cliente?.endereco ?? "").match(/CEP:\s*([\d-]+)/) || [])[1];
  const taxa = taxaEntregaPorCep(cep);
  if (taxa === null) throw new Error("CEP de entrega inválido.");
  items.push({ title: "Taxa de Entrega", quantity: 1, unit_price: taxa, currency_id: "BRL" });

  const total = arred(items.reduce((s, i) => s + i.unit_price * i.quantity, 0));
  return { items, total };
}

/** Só aprova quando o Mercado Pago diz approved e moeda/valor batem com o pedido. */
export function pagamentoConfere(pagamento, pedido) {
  if (!pagamento || !pedido) return false;
  if (pagamento.status !== "approved") return false;
  if (pagamento.currency_id !== "BRL") return false;
  if (pagamento.external_reference !== pedido.external_reference) return false;
  const pago = Number(pagamento.transaction_amount);
  return Math.abs(pago - Number(pedido.total)) < 0.01;
}

/** Extrai o id do pagamento do aviso (corpo ou query). Só dígitos. */
export function idPagamentoDoAviso(body = {}, query = {}) {
  const tipo = body.type || body.topic || query.type || query.topic;
  const acao = body.action || "";
  if (tipo !== "payment" && !acao.startsWith("payment.")) return null;
  const id = String(body.data?.id ?? query["data.id"] ?? query.id ?? body.id ?? "");
  return /^\d+$/.test(id) ? id : null;
}
