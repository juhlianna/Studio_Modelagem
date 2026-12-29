import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '20mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Juhlianna Modelagem Digital' });
});

app.post('/api/ai/analyze-pattern', async (req, res) => {
  try {
    const { imageBase64, mimeType, userContext } = req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Imagem não enviada para análise.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Chave da API Gemini não configurada no ambiente do servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
      });
      return;
    }

    const cleanMime =
      typeof mimeType === 'string' && /^image\/(png|jpeg|jpg|webp)$/i.test(mimeType)
        ? mimeType.toLowerCase() === 'image/jpg'
          ? 'image/jpeg'
          : mimeType.toLowerCase()
        : 'image/jpeg';

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+]+;base64,/, '');

    const systemInstruction = `Você é uma especialista em modelagem de costura e lingerie industrial para o aplicativo "Juhlianna Modelagem Digital".
Analise visualmente a fotografia de molde de costura enviada pelo usuário e responda ESTRITAMENTE em português (pt-BR), seguindo o esquema JSON solicitado.

REGRAS CRÍTICAS DE PRECISÃO:
1. NUNCA invente, estime ou fabrique medidas em centímetros ou milímetros que não estejam explicitamente escritas na imagem ou informadas pelo usuário. Se não houver medida visível ou escala calibrada, deixe claro em "measurementsWarning".
2. Descreva apenas elementos realmente observáveis na imagem: silhuetas das peças, curvas (cava, decote, cintura, perna, gancho, lateral, bojo), marcações (piques, linha do fio, dobra, pences, marcação de elástico), linhas internas e eventuais falhas de captura (sombra forte, dobra do papel, desfoque, corte na borda, falta de referência de escala).
3. Todas as recomendações devem ser sugestões claras para revisão e aprovação humana antes de alterar o vetor.`;

    const promptText = userContext && typeof userContext === 'string'
      ? `Analise este molde de papel. Contexto informado pela usuária: ${userContext.slice(0, 400)}`
      : 'Analise esta fotografia de molde de papel. Identifique as peças, curvas, piques/marcações, linhas internas e possíveis falhas de contorno ou iluminação.';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: cleanMime,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: {
              type: 'string',
              description: 'Resumo objetivo do que foi observado na foto em português.',
            },
            detectedPieces: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  suggestedName: { type: 'string' },
                  suggestedCategory: {
                    type: 'string',
                    enum: [
                      'calcinha_tradicional',
                      'calcinha_fio_dental',
                      'calcinha_cintura_alta',
                      'calcinha_calecon',
                      'calcinha_infantil',
                      'sutia',
                      'top',
                      'bralette',
                      'body',
                      'corset',
                      'short_doll',
                      'pijama',
                      'base_geral',
                    ],
                  },
                  description: { type: 'string' },
                  confidence: { type: 'string', enum: ['alta', 'media', 'baixa'] },
                },
                required: ['suggestedName', 'suggestedCategory', 'description', 'confidence'],
              },
            },
            curves: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  region: { type: 'string' },
                  observation: { type: 'string' },
                },
                required: ['region', 'observation'],
              },
            },
            markingsAndNotches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string' },
                  location: { type: 'string' },
                  suggestion: { type: 'string' },
                },
                required: ['type', 'location', 'suggestion'],
              },
            },
            internalLines: {
              type: 'array',
              items: { type: 'string' },
            },
            contourFlaws: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  issue: { type: 'string' },
                  severity: { type: 'string', enum: ['leve', 'moderada', 'alta'] },
                  correctionSuggestion: { type: 'string' },
                },
                required: ['issue', 'severity', 'correctionSuggestion'],
              },
            },
            hasVisibleReference: { type: 'boolean' },
            measurementsWarning: { type: 'string' },
          },
          required: [
            'summary',
            'detectedPieces',
            'curves',
            'markingsAndNotches',
            'internalLines',
            'contourFlaws',
            'hasVisibleReference',
            'measurementsWarning',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'A IA não retornou resposta estruturada. Tente novamente com uma imagem mais nítida.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({ analysis: parsed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao consultar Gemini API.';
    console.error('[AI analyze-pattern error]:', message);

    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(403).json({
        error: 'Chave Gemini inválida ou sem permissão. Verifique a chave em Settings > Secrets.',
      });
      return;
    }

    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'Limite de uso da API Gemini atingido temporariamente. Aguarde alguns instantes e tente novamente.',
      });
      return;
    }

    res.status(500).json({ error: `Falha na análise visual com IA: ${message}` });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Juhlianna Modelagem Digital server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
