import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { assinaturaValida, protegerAdmin } from './seguranca.js';

import {
  MercadoPagoConfig,
  Preference,
  Payment,
} from "mercadopago";

import {
  montarItensPedido,
  pagamentoConfere,
  idPagamentoDoAviso,
  diaDaSemanaBrasil,
} from "./pedidos.js";

dotenv.config();

/* =========================================================
   CONFIGURAÇÃO
   ========================================================= */

export const app = express();

app.use(cors());
app.use(express.json());

const adminOnly = protegerAdmin({
  url: process.env.SUPABASE_URL,
  publicKey: process.env.SUPABASE_PUBLISHABLE_KEY,
});

if (!process.env.MP_ACCESS_TOKEN) {
  console.error(
    "ERRO CRÍTICO: MP_ACCESS_TOKEN não está definido no arquivo .env!"
  );
}

const client = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN,
});

/* =========================================================
   CAMINHO DO ARQUIVO DO CARDÁPIO
   ========================================================= */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CARDAPIO_FILE = path.join(
  __dirname,
  "cardapio.json"
);

/* =========================================================
   PEDIDOS — SUPABASE (persistência principal)
   Variáveis no Render: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY
   ========================================================= */

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(
    "ERRO CRÍTICO: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não definidos!"
  );
}

async function db(caminho, { method = "GET", body, prefer } = {}) {
  const resposta = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      ...(SUPABASE_KEY?.startsWith('sb_') ? {} : { Authorization: `Bearer ${SUPABASE_KEY}` }),
      "Content-Type": "application/json",
      Prefer: prefer || "return=representation",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const texto = await resposta.text();
  if (!resposta.ok) {
    throw new Error(`Supabase ${method} ${caminho} [${resposta.status}]: ${texto}`);
  }
  return texto ? JSON.parse(texto) : null;
}

const ref = (v) => encodeURIComponent(v);

/* =========================================================
   CARDÁPIO
   ========================================================= */

/*
 * Esses valores são os valores iniciais
 * do seu cardapio.ts.
 *
 * O backend vai guardar somente as alterações.
 */

const cardapioInicial = {
  "Simples Burguer": {
    preco: 15,
    disponivel: true,
  },

  "X-Burguer": {
    preco: 22,
    disponivel: true,
  },

  "X-Salada": {
    preco: 25,
    disponivel: true,
  },

  "X-Egg": {
    preco: 30,
    disponivel: true,
  },

  "X-Frango": {
    preco: 30,
    disponivel: true,
  },

  "X-Bacon (1 Kilo)": {
    preco: 35,
    disponivel: true,
  },

  "X-Tudo (2 Kilo)": {
    preco: 100,
    disponivel: true,
  },

  "Dog Simples": {
    preco: 12,
    disponivel: true,
  },

  "Dog Duplo": {
    preco: 15,
    disponivel: true,
  },

  "Dog Presunto e Queijo": {
    preco: 18,
    disponivel: true,
  },

  "Dog Frango": {
    preco: 22,
    disponivel: true,
  },

  "Dog Bacon": {
    preco: 24,
    disponivel: true,
  },

  "Dog Frango e Bacon (1 Kilo)": {
    preco: 35,
    disponivel: true,
  },
};

/* =========================================================
   CARREGAR CARDÁPIO
   ========================================================= */

function carregarCardapio() {
  try {
    if (!fs.existsSync(CARDAPIO_FILE)) {
      fs.writeFileSync(
        CARDAPIO_FILE,
        JSON.stringify(
          cardapioInicial,
          null,
          2
        ),
        "utf-8"
      );

      return { ...cardapioInicial };
    }

    const arquivo = fs.readFileSync(
      CARDAPIO_FILE,
      "utf-8"
    );

    const dados = JSON.parse(arquivo);

    return {
      ...cardapioInicial,
      ...dados,
    };
  } catch (error) {
    console.error(
      "Erro ao carregar cardápio:",
      error
    );

    return { ...cardapioInicial };
  }
}

/* =========================================================
   SALVAR CARDÁPIO
   ========================================================= */

function salvarCardapio(cardapio) {
  try {
    fs.writeFileSync(
      CARDAPIO_FILE,
      JSON.stringify(
        cardapio,
        null,
        2
      ),
      "utf-8"
    );

    return true;
  } catch (error) {
    console.error(
      "Erro ao salvar cardápio:",
      error
    );

    return false;
  }
}

/* =========================================================
   GET CARDÁPIO
   ========================================================= */

app.get("/cardapio", (req, res) => {
  try {
    const cardapio = carregarCardapio();

    return res.json(cardapio);
  } catch (error) {
    console.error(
      "Erro ao buscar cardápio:",
      error
    );

    return res.status(500).json({
      error: "Erro ao carregar cardápio.",
    });
  }
});

/* =========================================================
   ATUALIZAR PRODUTO
   ========================================================= */

app.put(
  "/cardapio/:nome",
  adminOnly,
  (req, res) => {
    try {
      const nomeProduto =
        decodeURIComponent(req.params.nome);

      const {
        preco,
        precoPromocional,
        disponivel,
        promocaoDoDia,
        diaPromocao,
      } = req.body

      const cardapio =
        carregarCardapio();

      if (!cardapio[nomeProduto]) {
        return res.status(404).json({
          error:
            "Produto não encontrado no cardápio.",
        });
      }

      /* =========================
         PREÇO
         ========================= */

      if (preco !== undefined) {
        const novoPreco = Number(preco);

        if (
          Number.isNaN(novoPreco) ||
          novoPreco < 0
        ) {
          return res.status(400).json({
            error: "Preço inválido.",
          });
        }

        cardapio[nomeProduto].preco =
          novoPreco;
      }




      /* =========================
         PREÇO PROMOCIONAL
         ========================= */

      if (precoPromocional !== undefined) {
        const novoPrecoPromocional =
          Number(precoPromocional);

        if (
          Number.isNaN(novoPrecoPromocional) ||
          novoPrecoPromocional < 0
        ) {
          return res.status(400).json({
            error: "Preço promocional inválido.",
          });
        }

        cardapio[nomeProduto].precoPromocional =
          novoPrecoPromocional;
      }





      /* =========================
         DISPONIBILIDADE
         ========================= */

      if (disponivel !== undefined) {
        cardapio[nomeProduto].disponivel =
          Boolean(disponivel);
      }

      /* =========================
         PROMOÇÃO DO DIA
         ========================= */

      if (
        promocaoDoDia !== undefined
      ) {
        cardapio[nomeProduto].promocaoDoDia =
          Boolean(promocaoDoDia);
      }

      /* =========================
         DIA DA PROMOÇÃO
         ========================= */

      if (
        diaPromocao !== undefined
      ) {
        cardapio[nomeProduto].diaPromocao =
          String(diaPromocao || "");
      }

      const salvo =
        salvarCardapio(cardapio);

      if (!salvo) {
        return res.status(500).json({
          error:
            "Não foi possível salvar o cardápio.",
        });
      }

      console.log(
        `[CARDÁPIO] ${nomeProduto} atualizado:`,
        cardapio[nomeProduto]
      );

      return res.json({
        success: true,
        produto: nomeProduto,
        dados:
          cardapio[nomeProduto],
      });
    } catch (error) {
      console.error(
        "Erro ao atualizar produto:",
        error
      );

      return res.status(500).json({
        error:
          "Erro interno ao atualizar produto.",
      });
    }
  }
);

/* =========================================================
   MERCADO PAGO — CRIAR PREFERÊNCIA
   Preços e taxa calculados no servidor; o navegador só envia
   nomes e quantidades.
   ========================================================= */

app.post("/criar-preferencia", async (req, res) => {
  const { items, cliente } = req.body || {};

  let pedido;
  try {
    pedido = montarItensPedido(
      items,
      cliente,
      carregarCardapio(),
      diaDaSemanaBrasil()
    );
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  const externalReference = `PEDIDO-${randomUUID()}`;

  const clienteSeguro = {
    nome: String(cliente?.nome || "").slice(0, 120),
    telefone: String(cliente?.telefone || "").slice(0, 30),
    endereco: String(cliente?.endereco || "").slice(0, 400),
  };

  try {
    await db("pedidos", {
      method: "POST",
      body: {
        external_reference: externalReference,
        items: pedido.items,
        total: pedido.total,
        cliente: clienteSeguro,
        status_pagamento: "pending",
        status_preparo: "aguardando_pagamento",
      },
    });
  } catch (error) {
    console.error("[PEDIDO] Falha ao gravar no Supabase:", error.message);
    return res.status(500).json({ error: "Não foi possível registrar o pedido." });
  }

  try {
    const result = await new Preference(client).create({
      body: {
        items: pedido.items,
        external_reference: externalReference,
        back_urls: {
          success: "https://sabor-real-lanches.vercel.app/",
          pending: "https://sabor-real-lanches.vercel.app/",
          failure: "https://sabor-real-lanches.vercel.app/",
        },
        notification_url: "https://sabor-real-lanches.onrender.com/webhook",
        auto_return: "approved",
      },
    });

    console.log(`[PREFERÊNCIA] ${externalReference} total R$ ${pedido.total}`);

    return res.json({
      init_point: result.init_point,
      external_reference: externalReference,
      total: pedido.total,
    });
  } catch (error) {
    console.error("Erro do Mercado Pago ao criar preferência; status:", error?.status || 'indisponível');
    return res.status(500).json({
      error: "Não foi possível iniciar o pagamento.",
    });
  }
});

/* =========================================================
   CONFIRMAR PAGAMENTO
   Consulta o pagamento real no Mercado Pago, localiza o pedido
   pelo external_reference e confere status, moeda e valor.
   ========================================================= */

async function confirmarPagamento(paymentId) {
  if (!/^\d+$/.test(String(paymentId))) return;
  let pagamento;
  try {
    pagamento = await new Payment(client).get({ id: paymentId });
  } catch (error) {
    if (error?.status === 404) {
      console.warn(`[WEBHOOK] Pagamento ${paymentId} não existe no Mercado Pago.`);
      return;
    }
    throw error;
  }

  if (String(pagamento.id) !== String(paymentId)) return;

  const externalReference = pagamento.external_reference;
  if (!externalReference) {
    console.warn(`[WEBHOOK] Pagamento ${paymentId} sem external_reference.`);
    return;
  }

  const [pedido] = await db(
    `pedidos?external_reference=eq.${ref(externalReference)}&select=*`
  );

  if (!pedido) {
    console.warn(`[WEBHOOK] Pedido ${externalReference} não encontrado.`);
    return;
  }

  if (pagamento.status === "approved") {
    if (!pagamentoConfere(pagamento, pedido)) {
      console.error(
        `[WEBHOOK] Valor divergente no pedido ${externalReference}: ` +
          `pago ${pagamento.currency_id} ${pagamento.transaction_amount}, esperado BRL ${pedido.total}. Não aprovado.`
      );
      return;
    }

    const atualizados = await db(
      `pedidos?id=eq.${pedido.id}&status_pagamento=eq.pending`,
      {
        method: "PATCH",
        body: {
          status_pagamento: "approved",
          payment_id: String(paymentId),
          status_preparo: "recebido",
        },
      }
    );

    if (atualizados.length > 0) {
      console.log(`[PEDIDO APROVADO] ${externalReference} (pagamento ${paymentId})`);
    }
    return;
  }

  if (
    (pagamento.status === "refunded" || pagamento.status === "charged_back") &&
    pedido.payment_id === String(paymentId)
  ) {
    await db(`pedidos?id=eq.${pedido.id}`, {
      method: "PATCH",
      body: { status_pagamento: pagamento.status },
    });
    console.log(`[PEDIDO ${pagamento.status.toUpperCase()}] ${externalReference}`);
    return;
  }

  console.log(
    `[WEBHOOK] Pagamento ${paymentId} do pedido ${externalReference} está "${pagamento.status}". Nada alterado.`
  );
}

/* =========================================================
   WEBHOOK MERCADO PAGO
   ========================================================= */

app.post("/webhook", async (req, res) => {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return res.status(503).send('Webhook não configurado');
  if (!assinaturaValida(req.headers, req.query, secret)) {
    return res.status(401).send('Assinatura inválida');
  }
  // Only trust the signed query ID, never an unsigned body ID.
  const paymentId = idPagamentoDoAviso({}, { type: 'payment', 'data.id': req.query['data.id'] });

  if (!paymentId) {
    return res.status(200).send("Ignorado");
  }

  try {
    await confirmarPagamento(paymentId);
    return res.status(200).send("OK");
  } catch (error) {
    console.error("[WEBHOOK ERRO]:", error.message || error);
    // 500 faz o Mercado Pago tentar de novo.
    return res.status(500).send("Erro");
  }
});

// The unguessable order reference is returned only to the buyer at checkout.
// Return no customer details and never use a status supplied by the browser.
app.post('/confirmar-pagamento', async (req, res) => {
  const reference = req.body?.external_reference;
  if (typeof reference !== 'string' || !/^PEDIDO-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reference)) {
    return res.status(400).json({ error: 'Referência inválida.' });
  }
  try {
    const [pedido] = await db(`pedidos?external_reference=eq.${ref(reference)}&select=id,external_reference,total,status_pagamento,payment_id`);
    if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado.' });
    const search = await new Payment(client).search({ options: {
      external_reference: reference, sort: 'date_created', criteria: 'desc', limit: 50,
    } });
    for (const payment of search.results || []) {
      if (payment.status === 'approved' && payment.external_reference === reference && /^\d+$/.test(String(payment.id))) {
        await confirmarPagamento(payment.id);
      }
    }
    const [atual] = await db(`pedidos?external_reference=eq.${ref(reference)}&select=status_pagamento`);
    return res.json({ approved: atual?.status_pagamento === 'approved' });
  } catch {
    return res.status(503).json({ error: 'Não foi possível confirmar o pagamento. Tente novamente.' });
  }
});

/* =========================================================
   PEDIDOS — LEITURA E ATUALIZAÇÃO
   ========================================================= */

app.get("/pedidos", adminOnly, async (req, res) => {
  try {
    const linhas = await db("pedidos?select=*&order=created_at.desc&limit=500");

    return res.json(
      linhas.map((p) => ({
        id: p.id,
        external_reference: p.external_reference,
        items: p.items,
        total: Number(p.total),
        cliente: p.cliente,
        status: p.status_pagamento,
        statusPreparo: p.status_preparo,
        paymentId: p.payment_id,
        createdAt: p.created_at,
      }))
    );
  } catch (error) {
    console.error("[PEDIDOS] Erro ao ler:", error.message);
    return res.status(500).json({ error: "Erro ao buscar pedidos." });
  }
});

const STATUS_PREPARO = [
  "aguardando_pagamento",
  "recebido",
  "em_producao",
  "saiu_para_entrega",
  "finalizado",
  "cancelado",
];

app.patch("/pedidos/:ref/preparo", adminOnly, async (req, res) => {
  const status = String(req.body?.status_preparo || "");
  if (!STATUS_PREPARO.includes(status)) {
    return res.status(400).json({ error: "Status de preparo inválido." });
  }
  try {
    const atualizados = await db(
      `pedidos?external_reference=eq.${ref(req.params.ref)}`,
      { method: "PATCH", body: { status_preparo: status } }
    );
    if (atualizados.length === 0) {
      return res.status(404).json({ error: "Pedido não encontrado." });
    }
    return res.json({ success: true, status_preparo: status });
  } catch (error) {
    console.error("[PEDIDOS] Erro ao atualizar:", error.message);
    return res.status(500).json({ error: "Erro ao atualizar pedido." });
  }
});

/* =========================================================
   SERVIDOR
   ========================================================= */

const PORT =
  process.env.PORT || 3001;

if (process.argv[1] === __filename) app.listen(
  PORT,
  () => {
    console.log(
      `Servidor rodando na porta ${PORT}`
    );

    console.log(
      `API do cardápio: http://localhost:${PORT}/cardapio`
    );
  }
);


