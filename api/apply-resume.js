import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readRequestBody, sendJson, validatePdfBase64 } from './_lib/gemini.js';

const DEFAULT_PASSCODE = '$@b!!';
const DEFAULT_GITHUB_REPO = 'ashwiths/Portfolio-2';

function verifyPasscode(submitted, expected) {
  const a = Buffer.from(String(submitted || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

async function commitPdfToGitHub({ base64Content, fileName, token, repo }) {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/public/resume.pdf`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'Portfolio-Resume-Workspace',
  };

  let existingSha;
  const lookup = await fetch(apiUrl, { headers });
  if (lookup.ok) {
    const meta = await lookup.json();
    existingSha = meta?.sha;
  }

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `chore(resume): update public/resume.pdf (${fileName || 'resume.pdf'})`,
      content: base64Content,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    throw new Error(`GitHub Contents update failed (${putRes.status}): ${errText.slice(0, 180)}`);
  }

  const commitMeta = await putRes.json();
  return commitMeta?.commit?.sha || null;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  let body;
  try {
    body = await readRequestBody(req);
  } catch (error) {
    sendJson(res, error.statusCode || 400, {
      error: error.statusCode === 413 ? error.message : 'Invalid JSON request body.',
    });
    return;
  }

  const expectedPasscode = process.env.PORTFOLIO_PASSCODE || DEFAULT_PASSCODE;
  if (!verifyPasscode(body.passcode, expectedPasscode)) {
    sendJson(res, 401, {
      error: 'Invalid passcode. Access denied.',
    });
    return;
  }

  const pdfCheck = validatePdfBase64(body.resumeBase64);
  if (pdfCheck.error) {
    sendJson(res, pdfCheck.statusCode, { error: pdfCheck.error });
    return;
  }

  const pdfBuffer = Buffer.from(pdfCheck.base64, 'base64');
  if (pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    sendJson(res, 400, { error: 'Provided file is not a valid PDF document.' });
    return;
  }

  const fileName = String(body.fileName || 'INFANT ASHIL A UPDATED RESUME.pdf').trim();
  const appliedAt = new Date().toISOString();

  // If deployed on Vercel with optional GITHUB_TOKEN, commit public/resume.pdf back to repo
  if (process.env.VERCEL) {
    const ghToken = process.env.GITHUB_TOKEN;
    if (ghToken) {
      try {
        const repo = process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO;
        const commitSha = await commitPdfToGitHub({
          base64Content: pdfCheck.base64,
          fileName,
          token: ghToken,
          repo,
        });
        sendJson(res, 200, {
          ok: true,
          mode: 'github-commit',
          commitSha,
          publicUrl: '/resume.pdf',
          fileName,
          sizeBytes: pdfBuffer.byteLength,
          appliedAt,
          message:
            'Committed updated resume to GitHub (public/resume.pdf). Live site will redeploy automatically and this session now serves the updated PDF.',
        });
        return;
      } catch (err) {
        sendJson(res, 502, { error: err?.message || 'Failed to publish resume to GitHub.' });
        return;
      }
    }

    sendJson(res, 200, {
      ok: true,
      mode: 'browser-override',
      publicUrl: '/resume.pdf',
      fileName,
      sizeBytes: pdfBuffer.byteLength,
      appliedAt,
      message:
        'Passcode verified! Portfolio download buttons on this browser now serve your updated PDF. (Set GITHUB_TOKEN on Vercel or apply locally to overwrite public/resume.pdf for all public visitors.)',
    });
    return;
  }

  // Local Node / Vite dev mode: write directly to public/resume.pdf
  try {
    const targetPath = path.resolve(process.cwd(), 'public', 'resume.pdf');
    await fs.writeFile(targetPath, pdfBuffer);

    sendJson(res, 200, {
      ok: true,
      mode: 'local-file',
      publicUrl: '/resume.pdf',
      fileName,
      sizeBytes: pdfBuffer.byteLength,
      appliedAt,
      message:
        'Applied to public/resume.pdf! Hero Download, Resume Modal, and /28122005 now serve this resume.',
    });
  } catch (error) {
    sendJson(res, 500, {
      error: error?.message || 'Failed to write public/resume.pdf on the local server.',
    });
  }
}
