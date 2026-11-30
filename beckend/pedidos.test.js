import test from "node:test";
import assert from "node:assert/strict";
import { montarItensPedido, pagamentoConfere, idPagamentoDoAviso, precoOficial } from "./pedidos.js";

const cardapio = {
  "X-Salada": { preco: 20, disponivel: true, promocaoDoDia: true, diaPromocao: "Sexta-feira", precoPromocional: 18 },
  "Dog Duplo": { preco: 15, disponivel: false },
};
const cliente = { endereco: "Rua Pelicano, 163 - CEP: 86000-010" }; // taxa 5 + 10%8 = 7

test("ignora o preço enviado pelo navegador", () => {
  const r = montarItensPedido([{ name: "X-Salada", quantity: 2, price: 0.01 }], cliente, cardapio, "Segunda-feira");
  assert.equal(r.items[0].unit_price, 20);
  assert.equal(r.total, 47);
});

test("aplica preço promocional só no dia da promoção", () => {
  assert.equal(precoOficial("X-Salada", cardapio, "Sexta-feira"), 18);
  assert.equal(precoOficial("X-Salada", cardapio, "Sábado"), 20);
});

test("recalcula a taxa de entrega e ignora a do navegador", () => {
  const r = montarItensPedido([{ name: "X-Salada", quantity: 1 }, { name: "Taxa de Entrega", quantity: 1, price: 0 }], cliente, cardapio, "Sábado");
  assert.equal(r.items.at(-1).unit_price, 7);
  assert.equal(r.total, 27);
});

test("recusa produto desconhecido, indisponível ou quantidade inválida", () => {
  assert.throws(() => montarItensPedido([{ name: "Inventado", quantity: 1 }], cliente, cardapio, "Sábado"));
  assert.throws(() => montarItensPedido([{ name: "Dog Duplo", quantity: 1 }], cliente, cardapio, "Sábado"));
  assert.throws(() => montarItensPedido([{ name: "X-Salada", quantity: -3 }], cliente, cardapio, "Sábado"));
});

const pedido = { external_reference: "PEDIDO-abc", total: 27 };
const pago = { status: "approved", currency_id: "BRL", external_reference: "PEDIDO-abc", transaction_amount: 27 };

test("aprova só pagamento aprovado, do mesmo pedido e com valor igual", () => {
  assert.equal(pagamentoConfere(pago, pedido), true);
  assert.equal(pagamentoConfere({ ...pago, status: "pending" }, pedido), false);
  assert.equal(pagamentoConfere({ ...pago, transaction_amount: 1 }, pedido), false);
  assert.equal(pagamentoConfere({ ...pago, external_reference: "PEDIDO-outro" }, pedido), false);
  assert.equal(pagamentoConfere({ ...pago, currency_id: "USD" }, pedido), false);
});

test("aviso do Mercado Pago só aceita id numérico de pagamento", () => {
  assert.equal(idPagamentoDoAviso({ type: "payment", data: { id: "123" } }), "123");
  assert.equal(idPagamentoDoAviso({}, { topic: "payment", id: "456" }), "456");
  assert.equal(idPagamentoDoAviso({ type: "payment", data: { id: "1;drop" } }), null);
  assert.equal(idPagamentoDoAviso({ type: "merchant_order", data: { id: "1" } }), null);
});
