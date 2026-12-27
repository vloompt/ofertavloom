// Porta da IA gratis para o chat do Arena, que vive noutra conta Vercel (tiago-severino, sem saldo gratis).
// So entra quem traz o token assinado pela Vercel do projeto do Arena; daqui segue com o token desta equipa (27/12/2026).
const crypto = require("crypto");
const DONO = "tiago-severino", PROJETOS = ["prj_z3HPdcplZQC2cCBwW6Rk3i80lb2Q"];
const EMISSOR = `https://oidc.vercel.com/${DONO}`;
const { MODELOS } = require("./_ia.js");
let chaves = null, lidas = 0;
async function jwks(kid) {
  if (!chaves || Date.now() - lidas > 3600e3 || !chaves.some((k) => k.kid === kid)) {
    chaves = (await (await fetch(`${EMISSOR}/.well-known/jwks`, { signal: AbortSignal.timeout(5000) })).json()).keys; lidas = Date.now();
  }
  return chaves.find((k) => k.kid === kid);
}
async function valido(tok) {
  const [h, p, s] = String(tok).split(".");
  if (!s) return false;
  const cab = JSON.parse(Buffer.from(h, "base64url")), c = JSON.parse(Buffer.from(p, "base64url"));
  if (cab.alg !== "RS256" || c.iss !== EMISSOR || c.aud !== `https://vercel.com/${DONO}`) return false;
  if (!PROJETOS.includes(c.project_id) || !(c.exp * 1000 > Date.now())) return false;
  const k = await jwks(cab.kid);
  return !!k && crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: k, format: "jwk" }), Buffer.from(s, "base64url"));
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ erro: "so POST" });
  let ok = false;
  try { ok = await valido((req.headers.authorization || "").replace(/^Bearer /, "")); } catch (e) { console.error("token", e.message); }
  if (!ok) return res.status(403).json({ erro: "sem acesso" });
  const corpo = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  if (!MODELOS.includes(corpo.model) || JSON.stringify(corpo).length > 120000) return res.status(400).json({ erro: "pedido recusado" });
  const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${req.headers["x-vercel-oidc-token"]}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...corpo, max_tokens: Math.min(corpo.max_tokens || 400, 2000), stream: false }),
  });
  res.status(r.status).setHeader("Content-Type", "application/json");
  return res.end(await r.text());
};
