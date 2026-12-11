import { jsPDF } from 'jspdf';

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

function sanitizePdfText(value) {
  return String(value || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2192\u2197]/g, '->')
    .replace(/\u2022/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function drawResumeIntoDoc(doc, resume, cfg) {
  const margin = cfg.marginPt;
  const contentWidth = A4_WIDTH_PT - margin * 2;
  const pageBottom = A4_HEIGHT_PT - margin;
  const bodySize = cfg.fontSizePt;
  const lineStep = bodySize * cfg.lineHeight;
  const sectionGap = cfg.sectionGapPt;
  const firstPageStartY = margin + 10;
  const nextPageStartY = margin + 6;

  let y = firstPageStartY;

  const ensureSpace = (neededHeight) => {
    if (y + neededHeight > pageBottom) {
      doc.addPage('a4', 'portrait');
      y = nextPageStartY;
    }
  };

  const drawWrappedText = (text, x, maxWidth, fontSize, style = 'normal', color = [30, 30, 30]) => {
    const clean = sanitizePdfText(text);
    if (!clean) return;
    doc.setFont('helvetica', style);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean, maxWidth);
    const step = fontSize * cfg.lineHeight;
    for (const line of lines) {
      ensureSpace(step);
      doc.text(line, x, y);
      y += step;
    }
  };

  const drawSectionHeader = (title) => {
    y += sectionGap * 0.4;
    ensureSpace(bodySize + 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bodySize + 1.1);
    doc.setTextColor(17, 17, 17);
    doc.text(sanitizePdfText(title).toUpperCase(), margin, y);
    y += 3.5;
    doc.setDrawColor(60, 60, 60);
    doc.setLineWidth(0.6);
    doc.line(margin, y, A4_WIDTH_PT - margin, y);
    y += bodySize + 2;
  };

  // Header: Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.min(20, bodySize * 2.05));
  doc.setTextColor(15, 15, 15);
  doc.text(sanitizePdfText(resume.name || 'INFANT ASHIL A').toUpperCase(), margin, y);
  y += bodySize * 1.45;

  // Contact line
  if (resume.contactLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodySize * 0.94);
    doc.setTextColor(45, 45, 45);
    doc.text(sanitizePdfText(resume.contactLine), margin, y);
    y += lineStep * 0.95;
  }

  // Clickable links row
  const links = (Array.isArray(resume.links) ? resume.links : []).filter((l) => sanitizePdfText(l?.label));
  if (links.length > 0) {
    let linkX = margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bodySize * 0.94);
    links.forEach((link, idx) => {
      const label = sanitizePdfText(link.label);
      if (!label) return;
      doc.setTextColor(20, 20, 20);
      if (link.url && /^https?:\/\//i.test(link.url)) {
        doc.textWithLink(label, linkX, y, { url: link.url });
      } else {
        doc.text(label, linkX, y);
      }
      const labelW = doc.getTextWidth(label);
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(0.45);
      doc.line(linkX, y + 1.2, linkX + labelW, y + 1.2);
      linkX += labelW;
      if (idx < links.length - 1) {
        const sep = '  |  ';
        doc.setFont('helvetica', 'normal');
        doc.text(sep, linkX, y);
        linkX += doc.getTextWidth(sep);
        doc.setFont('helvetica', 'bold');
      }
    });
    y += lineStep * 0.85;
  }

  // Headline banner between rules
  if (sanitizePdfText(resume.headline)) {
    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.7);
    doc.line(margin, y, A4_WIDTH_PT - margin, y);
    y += bodySize * 1.35;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bodySize + 2.2);
    doc.setTextColor(17, 17, 17);
    doc.text(sanitizePdfText(resume.headline).toUpperCase(), A4_WIDTH_PT / 2, y, { align: 'center' });
    y += 5;
    doc.line(margin, y, A4_WIDTH_PT - margin, y);
    y += sectionGap * 0.7;
  }

  // Professional Summary
  if (sanitizePdfText(resume.summary)) {
    drawSectionHeader('PROFESSIONAL SUMMARY');
    drawWrappedText(resume.summary, margin, contentWidth, bodySize, 'normal', [35, 35, 35]);
    y += sectionGap * 0.45;
  }

  // Technical Skills
  const skills = (Array.isArray(resume.skills) ? resume.skills : []).filter(
    (s) => sanitizePdfText(s?.category) && sanitizePdfText(s?.items),
  );
  if (skills.length > 0) {
    drawSectionHeader('TECHNICAL SKILLS');
    const labelColW = Math.min(130, contentWidth * 0.25);
    const valX = margin + labelColW + 10;
    const valW = contentWidth - labelColW - 10;

    for (const row of skills) {
      const cat = sanitizePdfText(row.category).toUpperCase();
      const itemsText = sanitizePdfText(row.items);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize);
      const wrappedItems = doc.splitTextToSize(itemsText, valW);
      const blockHeight = Math.max(1, wrappedItems.length) * lineStep;
      ensureSpace(blockHeight);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(20, 20, 20);
      doc.text(cat, margin, y);
      doc.text(':', margin + labelColW, y);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(35, 35, 35);
      for (const line of wrappedItems) {
        doc.text(line, valX, y);
        y += lineStep;
      }
    }
    y += sectionGap * 0.35;
  }

  // Experience
  const experience = (Array.isArray(resume.experience) ? resume.experience : []).filter((e) =>
    sanitizePdfText(e?.organization),
  );
  if (experience.length > 0) {
    drawSectionHeader('EXPERIENCE');
    for (const exp of experience) {
      const titleLeft = sanitizePdfText(`${exp.organization}${exp.role ? ` | ${exp.role}` : ''}`);
      const periodRight = sanitizePdfText(exp.period);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize);
      const rightReserve = periodRight ? doc.getTextWidth(periodRight) + 14 : 0;
      doc.setFont('helvetica', 'bold');
      const titleLines = doc.splitTextToSize(titleLeft, Math.max(120, contentWidth - rightReserve));
      ensureSpace(lineStep * (titleLines.length + 1));

      titleLines.forEach((line, idx) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodySize);
        doc.setTextColor(17, 17, 17);
        doc.text(line, margin, y);
        if (idx === 0 && periodRight) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(65, 65, 65);
          doc.text(periodRight, A4_WIDTH_PT - margin, y, { align: 'right' });
        }
        y += lineStep;
      });

      for (const bullet of exp.bullets || []) {
        const cleanBullet = sanitizePdfText(bullet);
        if (!cleanBullet) continue;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodySize * 0.96);
        doc.setTextColor(35, 35, 35);
        const lines = doc.splitTextToSize(cleanBullet, contentWidth - 12);
        const step = bodySize * 0.96 * cfg.lineHeight;
        lines.forEach((line, idx) => {
          ensureSpace(step);
          if (idx === 0) doc.text('-', margin + 3, y);
          doc.text(line, margin + 12, y);
          y += step;
        });
      }
      y += sectionGap * 0.35;
    }
  }

  // Projects
  const projects = (Array.isArray(resume.projects) ? resume.projects : []).filter((p) =>
    sanitizePdfText(p?.title),
  );
  if (projects.length > 0) {
    drawSectionHeader('PROJECTS');
    projects.forEach((proj, idx) => {
      const heading = sanitizePdfText(`${idx + 1}. ${proj.title}`);
      const metaLine = sanitizePdfText([proj.subtitle, proj.tech].filter(Boolean).join(' | '));
      const hasUrl = Boolean(proj.url && /^https?:\/\//i.test(proj.url));
      const linkText = hasUrl ? sanitizePdfText(proj.url.replace(/^https?:\/\//i, '').replace(/\/$/, '')) : '';
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize * 0.88);
      const urlReserve = linkText ? doc.getTextWidth(linkText) + 14 : 0;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(bodySize);
      const headingLines = doc.splitTextToSize(heading, Math.max(120, contentWidth - urlReserve));
      ensureSpace(lineStep * (headingLines.length + 1));

      headingLines.forEach((line, hIdx) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodySize);
        doc.setTextColor(17, 17, 17);
        doc.text(line, margin, y);
        if (hIdx === 0 && hasUrl) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(bodySize * 0.88);
          doc.setTextColor(55, 55, 55);
          doc.textWithLink(linkText, A4_WIDTH_PT - margin, y, { url: proj.url, align: 'right' });
        }
        y += lineStep * 0.95;
      });

      if (metaLine) {
        drawWrappedText(metaLine, margin + 10, contentWidth - 10, bodySize * 0.92, 'italic', [60, 60, 60]);
      }

      for (const bullet of proj.bullets || []) {
        const cleanBullet = sanitizePdfText(bullet);
        if (!cleanBullet) continue;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodySize * 0.95);
        doc.setTextColor(35, 35, 35);
        const lines = doc.splitTextToSize(cleanBullet, contentWidth - 14);
        const step = bodySize * 0.95 * cfg.lineHeight;
        lines.forEach((line, bIdx) => {
          ensureSpace(step);
          if (bIdx === 0) doc.text('-', margin + 5, y);
          doc.text(line, margin + 14, y);
          y += step;
        });
      }
      y += sectionGap * 0.35;
    });
  }

  // Education
  const education = (Array.isArray(resume.education) ? resume.education : []).filter((e) =>
    sanitizePdfText(e?.institution),
  );
  if (education.length > 0) {
    drawSectionHeader('EDUCATION');
    for (const edu of education) {
      const header = sanitizePdfText(`${edu.institution}${edu.degree ? ` | ${edu.degree}` : ''}`);
      const periodRight = sanitizePdfText(edu.period);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize);
      const rightReserve = periodRight ? doc.getTextWidth(periodRight) + 14 : 0;
      doc.setFont('helvetica', 'bold');
      const headerLines = doc.splitTextToSize(header, Math.max(120, contentWidth - rightReserve));
      ensureSpace(lineStep * (headerLines.length + 0.5));

      headerLines.forEach((line, hIdx) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodySize);
        doc.setTextColor(17, 17, 17);
        doc.text(line, margin, y);
        if (hIdx === 0 && periodRight) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(65, 65, 65);
          doc.text(periodRight, A4_WIDTH_PT - margin, y, { align: 'right' });
        }
        y += lineStep;
      });
      if (edu.details) {
        drawWrappedText(edu.details, margin + 10, contentWidth - 10, bodySize * 0.94, 'normal', [45, 45, 45]);
      }
      y += sectionGap * 0.25;
    }
  }

  // Achievements
  const achievements = (Array.isArray(resume.achievements) ? resume.achievements : [])
    .map(sanitizePdfText)
    .filter(Boolean);
  if (achievements.length > 0) {
    drawSectionHeader('ACHIEVEMENTS');
    for (const clean of achievements) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize * 0.95);
      doc.setTextColor(35, 35, 35);
      const lines = doc.splitTextToSize(clean, contentWidth - 12);
      const step = bodySize * 0.95 * cfg.lineHeight;
      lines.forEach((line, idx) => {
        ensureSpace(step);
        if (idx === 0) doc.text('-', margin + 3, y);
        doc.text(line, margin + 12, y);
        y += step;
      });
    }
  }

  const pageCount = doc.getNumberOfPages();
  const activeStartY = pageCount === 1 ? firstPageStartY : nextPageStartY;
  const usableSpan = Math.max(1, pageBottom - activeStartY);
  const lastPageFillRatio = Math.min(1, Math.max(0, (y - activeStartY) / usableSpan));

  return { pageCount, endY: y, lastPageFillRatio };
}

function renderCandidate(resume, cfg) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const metrics = drawResumeIntoDoc(doc, resume, cfg);
  return { doc, config: cfg, ...metrics };
}

function compactToMaxPages(resume, initial, targetPages, {
  maxSteps = 14,
  minFont = 7.2,
  minLine = 1.07,
  minGap = 4.0,
  minMargin = 18,
} = {}) {
  let cur = initial;
  if (cur.pageCount <= targetPages) {
    return cur;
  }
  for (let step = 1; step <= maxSteps; step += 1) {
    const tighter = renderCandidate(resume, {
      fontSizePt: Math.max(minFont, initial.config.fontSizePt - step * 0.2),
      lineHeight: Math.max(minLine, initial.config.lineHeight - step * 0.015),
      sectionGapPt: Math.max(minGap, initial.config.sectionGapPt - step * 0.4),
      marginPt: Math.max(minMargin, initial.config.marginPt - step * 0.65),
    });
    cur = tighter;
    if (tighter.pageCount <= targetPages) {
      break;
    }
  }
  return cur;
}

function expandToFillPage(resume, initial, {
  targetPages,
  desiredMinRatio = 0.89,
  maxRatio = 0.96,
  maxFont = 10.9,
  maxLine = 1.4,
  maxGap = 16,
  maxMargin = 33,
}) {
  if (initial.lastPageFillRatio >= desiredMinRatio) {
    return initial;
  }
  let cur = initial;
  for (let step = 1; step <= 22; step += 1) {
    const nextConfig = {
      fontSizePt: Math.min(maxFont, cur.config.fontSizePt + 0.12),
      lineHeight: Math.min(maxLine, cur.config.lineHeight + 0.014),
      sectionGapPt: Math.min(maxGap, cur.config.sectionGapPt + 0.45),
      marginPt: Math.min(maxMargin, Math.max(24, cur.config.marginPt + 0.25)),
    };
    const unchanged =
      nextConfig.fontSizePt === cur.config.fontSizePt &&
      nextConfig.lineHeight === cur.config.lineHeight &&
      nextConfig.sectionGapPt === cur.config.sectionGapPt &&
      nextConfig.marginPt === cur.config.marginPt;
    if (unchanged) break;

    const expanded = renderCandidate(resume, nextConfig);
    if (expanded.pageCount > targetPages || expanded.lastPageFillRatio > maxRatio) {
      break;
    }
    cur = expanded;
    if (cur.lastPageFillRatio >= desiredMinRatio) {
      break;
    }
  }
  return cur;
}

/**
 * Generates an ATS-friendly vector PDF Blob & base64 from structured resume data.
 * Dynamically compacts overflow and scales up underfilled pages so the active page
 * fills ~88-96% of A4 height with no large empty whitespace or orphan trailing pages.
 */
export function buildResumePdf(resume, layout = {}) {
  const pageTarget = layout.pageTarget === 2 ? 2 : 1;
  const requestedFont = Number(layout.fontSizePt);
  const requestedLine = Number(layout.lineHeight);
  const requestedGap = Number(layout.sectionGapPt);
  const requestedMargin = Number(layout.marginPt);

  const baseConfig = {
    fontSizePt: Math.min(11.2, Math.max(7.8, requestedFont || (pageTarget === 1 ? 9.4 : 9.8))),
    lineHeight: Math.min(1.4, Math.max(1.12, requestedLine || (pageTarget === 1 ? 1.24 : 1.28))),
    sectionGapPt: Math.min(15, Math.max(5.5, requestedGap || (pageTarget === 1 ? 8.5 : 9.5))),
    marginPt: Math.min(36, Math.max(20, requestedMargin || (pageTarget === 1 ? 27 : 30))),
  };

  let best = renderCandidate(resume, baseConfig);

  if (pageTarget === 1) {
    best = compactToMaxPages(resume, best, 1);
    if (best.pageCount === 1) {
      best = expandToFillPage(resume, best, { targetPages: 1, desiredMinRatio: 0.9, maxRatio: 0.96 });
    }
  } else {
    best = compactToMaxPages(resume, best, 2, {
      maxSteps: 10,
      minFont: 8.2,
      minLine: 1.12,
      minGap: 5.0,
      minMargin: 22,
    });

    // Pull short Page 2 orphan blocks (<35% filled) onto Page 1 so no mostly-empty page renders
    if (best.pageCount === 2 && best.lastPageFillRatio < 0.35) {
      const consolidated = compactToMaxPages(resume, best, 1, {
        maxSteps: 12,
        minFont: 7.6,
        minLine: 1.09,
        minGap: 4.5,
        minMargin: 19,
      });
      if (consolidated.pageCount === 1) {
        best = consolidated;
      }
    }

    best = expandToFillPage(resume, best, {
      targetPages: best.pageCount,
      desiredMinRatio: 0.85,
      maxRatio: 0.95,
      maxMargin: 34,
    });
  }

  const blob = best.doc.output('blob');
  const dataUri = best.doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';

  return {
    blob,
    base64,
    pageCount: best.pageCount,
    fillPct: Math.round(best.lastPageFillRatio * 100),
    sizeBytes: blob.size,
    appliedConfig: best.config,
  };
}
