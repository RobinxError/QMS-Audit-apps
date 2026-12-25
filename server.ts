import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import * as XLSX from 'xlsx';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const apiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({ apiKey });

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Lightweight health check
  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      status: 'ok',
      authProvider: 'firebase-authentication',
      timestamp: new Date().toISOString(),
    });
  });

  // Preserve Gemini AI checklist extraction used by ChecklistManagerView
  app.post('/api/gemini/extract-checklist', async (req, res) => {
    try {
      const { fileContent, fileName, buyerName, targetSections } = req.body || {};
      if (!apiKey) {
        return res.status(200).json({
          success: false,
          fallbackMode: true,
          message: 'No GEMINI_API_KEY found. Utilizing local parsing engine.',
        });
      }

      const sectionsList =
        Array.isArray(targetSections) && targetSections.length > 0
          ? targetSections.join(', ')
          : [
              'Yarn Warehouse & Yarn Inspection',
              'Accessories & Trims Store',
              'Sample Section',
              'Knitting Section',
              'Linking Section',
              'Washing Section',
              'Finishing Section',
              'Packing Section',
              'Finished Goods Warehouse',
              'Quality Control & Inspection',
              'Measurement & Shrinkage Control',
              'Machine Maintenance & Calibration',
              'Needle & Sharp Tools Control',
              'Production Planning & Manufacturing Control Process (MCP)',
              'Document Control & Record Management',
              'Product Safety & Risk Assessment',
              'Housekeeping, 5S & Workplace Organization',
              'Training & Competency',
              'Corrective Action & Preventive Action (CAPA)',
            ].join(', ');

      const prompt = `You are a Senior QMS and Buyer Compliance Lead Auditor for a high-end export sweater manufacturing factory in Bangladesh.
Analyze the following uploaded document content from buyer/standards checklist: "${String(fileName || 'Buyer Checklist').slice(0, 120)}" (Buyer: ${String(buyerName || 'Unspecified Buyer').slice(0, 120)}).

Target Sections to categorize each question into:
${sectionsList}

Task:
Extract all distinct audit questions, compliance checkpoints, and criteria.
Preserve exact wording and requirement references.
Return a strictly valid JSON object with fields: buyerName, version, totalExtracted, summary, items[].

Document Content snippet/sample:
${typeof fileContent === 'string' ? fileContent.slice(0, 30000) : JSON.stringify(fileContent || '').slice(0, 30000)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
        },
      });

      const responseText = response.text || '{}';
      const parsed = JSON.parse(responseText);

      return res.json({
        success: true,
        data: parsed,
      });
    } catch (error: any) {
      console.error('Gemini extraction error:', error);
      return res.status(500).json({
        success: false,
        error: error?.message || 'Failed to process checklist with Gemini API',
      });
    }
  });

  // Preserve Excel/CSV spreadsheet parser used by ChecklistManagerView
  app.post('/api/parse-spreadsheet', async (req, res) => {
    try {
      const { base64Data, fileName } = req.body || {};
      if (!base64Data || typeof base64Data !== 'string') {
        return res.status(400).json({ error: 'No spreadsheet data provided' });
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const allRows = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
        return {
          sheetName,
          rows: json.slice(0, 150),
        };
      });

      return res.json({
        success: true,
        fileName: typeof fileName === 'string' ? fileName : 'spreadsheet.xlsx',
        sheetNames: workbook.SheetNames,
        sheets: allRows,
      });
    } catch (err) {
      console.error('Spreadsheet parse error:', err);
      return res.status(500).json({ error: 'Failed to parse spreadsheet.' });
    }
  });

  // Vite middleware in dev / static SPA fallback in production
  if (process.env.NODE_ENV !== 'production') {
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
    console.log(`Total QMS Audit Management running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
