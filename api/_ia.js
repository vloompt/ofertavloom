// IA GRATIS dos chats (27/12/2026). Ordem do Tiago: «Quero gratuito. Em todos.»
// Usa os 5 dolares de IA que a Vercel oferece por mes a equipa vloompt. NUNCA cai na OpenAI paga: sem saldo,
// a pagina mostra o calendario ou o telefone. NUNCA comprar creditos nem ligar o «auto-reload» nessa equipa.
// O plano gratis aceita 5 pedidos por minuto em cada modelo, por isso ha uma fila: cheio ou com erro, passa ao seguinte.
// Autenticacao: o token que a propria Vercel poe em cada pedido (x-vercel-oidc-token), sem chaves guardadas.
const PORTA = process.env.IA_GRATIS_URL || "https://ai-gateway.vercel.sh/v1/chat/completions";
const MODELOS = [
  // Ordem medida a 27/12/2026 com os nossos testes. NAO voltar a por: mistral-small (inventou que trabalhamos com o Sage),
  // nemotron-3-super (pediu latitude a pessoa), gpt-5-mini (texto interno na resposta), gpt-5-nano (erros de portugues),
  // gpt-oss-120b, ministral-14b e gemma-4 (escritorio errado), nova-2-lite e llama (recusam a nossa conversa).
  "openai/gpt-5.4-nano",
  "thinkingmachines/inkling-2-small",
  "nvidia/nemotron-3-ultra-550b-a55b",
  "mistral/mistral-large-3",
  "google/gemini-2.5-flash",
  "amazon/ergo-1.0",
];
let token = null;
const cheio = {}; // modelo -> ate quando esta cheio

function corpoPara(modelo, { messages, tools, tool_choice, max_tokens }) {
  const b = { model: modelo, max_tokens, temperature: 0.2 };
  // So vao os campos comuns: os extra de um modelo faziam outro recusar a conversa.
  b.messages = messages.map((m) => {
    const x = { role: m.role, content: m.content ?? "" };
    if (m.tool_calls?.length) x.tool_calls = m.tool_calls.map((t) => ({ id: t.id, type: "function", function: { name: t.function.name, arguments: t.function.arguments || "{}" } }));
    if (m.tool_call_id) x.tool_call_id = m.tool_call_id;
    return x;
  });
  if (tools?.length) { b.tools = tools; if (tool_choice && tool_choice !== "auto") b.tool_choice = tool_choice; }
  if (/gpt-5|gpt-oss/.test(modelo)) { delete b.temperature; b.reasoning_effort = "low"; b.max_tokens = max_tokens + 1100; }
  else if (/gemini|nemotron|inkling|ergo/.test(modelo)) b.reasoning_effort = "none";
  return b;
}

async function ia(pedido) {
  const cabecalho = token || process.env.VERCEL_OIDC_TOKEN;
  if (!cabecalho) throw new Error("IA gratis: sem token da Vercel");
  const falhas = [], limite = Date.now() + 26000;
  while (Date.now() < limite) {
    for (const modelo of MODELOS) {
      if (Date.now() > limite) break;
      if ((cheio[modelo] || 0) > Date.now()) { falhas.push(`${modelo} cheio`); continue; }
      try {
        const r = await fetch(PORTA, {
          method: "POST",
          headers: { Authorization: `Bearer ${cabecalho}`, "Content-Type": "application/json" },
          body: JSON.stringify(corpoPara(modelo, pedido)),
          signal: AbortSignal.timeout(11000),
        });
        if (!r.ok) {
          const txt = (await r.text()).slice(0, 200);
          if (r.status === 429) cheio[modelo] = Date.now() + 1000 * Math.min(60, Number((txt.match(/Retry after (\d+)s/) || [])[1]) || 15);
          falhas.push(`${modelo} ${r.status} ${r.status === 429 ? "" : txt}`);
          if (r.status === 401 || r.status === 402) throw Object.assign(new Error(txt), { fim: true });
          continue;
        }
        const c = (await r.json()).choices?.[0];
        const m = c?.message || {};
        const texto = Array.isArray(m.content) ? m.content.filter((p) => p.type === "text").map((p) => p.text).join("") : m.content || "";
        if (!m.tool_calls?.length && !texto.trim()) { falhas.push(`${modelo} vazio`); continue; }
        // Negritos em Markdown nao se mostram no chat e travessoes nunca saem (regra da casa).
        return { message: { role: "assistant", content: texto.replace(/\*\*/g, "").replace(/\u2011/g, "-").replace(/(\d)\s?[\u2013\u2014]\s?(\d)/g, "$1-$2").replace(/\s*[\u2013\u2014]\s*/g, ", "), ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) }, finish_reason: c.finish_reason, modelo };
      } catch (e) {
        if (e.fim) throw new Error(`IA gratis parada: ${falhas.join(" | ")}`);
        falhas.push(`${modelo} ${e.message}`);
      }
    }
    // Todos cheios: espera pelo primeiro que ficar livre (a pessoa ve as reticencias, nunca um erro).
    const livre = Math.min(...MODELOS.map((m) => cheio[m] || 0)) - Date.now();
    await new Promise((ok) => setTimeout(ok, Math.min(Math.max(livre + 200, 1500), 12000)));
  }
  throw new Error(`IA gratis sem resposta: ${falhas.join(" | ").slice(0, 600)}`);
}
ia.comPedido = (req) => { token = req?.headers?.["x-vercel-oidc-token"] || token; };
ia.MODELOS = MODELOS;
module.exports = ia;
