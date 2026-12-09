import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileDown,
  Files,
  Grid2x2,
  Layers,
  ListChecks,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  RotateCcw,
  ScanLine,
  Scissors,
  Search,
  SlidersHorizontal,
  Square,
  Store,
  Tag,
  Tags,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  Product,
  formatMoney,
  toBengaliDigits,
} from '../types/dokan';
import { DokanTranslations } from '../i18n/strings';
import {
  EncodedBarcode,
  encodeCode128,
  resolveCanonicalBarcodesForProducts,
} from '../utils/barcodeGenerator';

interface BarcodePrintViewProps {
  products: Product[];
  strings: DokanTranslations;
  language: AppLanguage;
  onBack: () => void;
}

type FixedLayoutPresetId = '1x5' | '1x7' | '1x10' | '2x5' | '3x7' | '4x9';
type LayoutPresetId = FixedLayoutPresetId | 'custom';

interface LayoutPreset {
  id: LayoutPresetId;
  cols: number;
  rows: number;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
  barHeightMm: number;
  titleFontPx: number;
  metaFontPx: number;
  codeFontPt: number;
}

const LAYOUT_PRESETS: Record<FixedLayoutPresetId, LayoutPreset> = {
  '1x5': {
    id: '1x5',
    cols: 1,
    rows: 5,
    labelEn: 'Wide (1×5 • 5/page)',
    labelBn: 'বড় সারি (১×৫ • ৫টি/পাতা)',
    descEn: 'Full-width large strip labels (1 column × 5 rows)',
    descBn: 'সম্পূর্ণ প্রস্থের বড় বারকোড লেবেল (১ কলাম × ৫ সারি)',
    barHeightMm: 23,
    titleFontPx: 14,
    metaFontPx: 12,
    codeFontPt: 10,
  },
  '1x7': {
    id: '1x7',
    cols: 1,
    rows: 7,
    labelEn: 'Wide Medium (1×7 • 7/page)',
    labelBn: 'মাঝারি সারি (১×৭ • ৭টি/পাতা)',
    descEn: 'Full-width medium barcode strips (1 column × 7 rows)',
    descBn: 'সম্পূর্ণ প্রস্থের মাঝারি বারকোড লেবেল (১ কলাম × ৭ সারি)',
    barHeightMm: 16,
    titleFontPx: 12,
    metaFontPx: 10.5,
    codeFontPt: 8.5,
  },
  '1x10': {
    id: '1x10',
    cols: 1,
    rows: 10,
    labelEn: 'Wide Strip (1×10 • 10/page)',
    labelBn: 'চিকন সারি (১×১০ • ১০টি/পাতা)',
    descEn: 'Full-width compact strip labels (1 column × 10 rows)',
    descBn: 'সম্পূর্ণ প্রস্থের চিকন বারকোড সারি (১ কলাম × ১০ সারি)',
    barHeightMm: 10.5,
    titleFontPx: 10.5,
    metaFontPx: 9,
    codeFontPt: 7.5,
  },
  '2x5': {
    id: '2x5',
    cols: 2,
    rows: 5,
    labelEn: 'Large (2×5 • 10/page)',
    labelBn: 'বড় (২×৫ • ১০টি/পাতা)',
    descEn: 'Extra wide bars for shelf tags & distant camera scan',
    descBn: 'বড় তাক ও দূর থেকে মোবাইল ক্যামেরা স্ক্যানের জন্য',
    barHeightMm: 21,
    titleFontPx: 13,
    metaFontPx: 11,
    codeFontPt: 9,
  },
  '3x7': {
    id: '3x7',
    cols: 3,
    rows: 7,
    labelEn: 'Standard (3×7 • 21/page)',
    labelBn: 'স্ট্যান্ডার্ড (৩×৭ • ২১টি/পাতা)',
    descEn: 'Optimal for iOS / Android camera & sticker sheets',
    descBn: 'iOS / Android ক্যামেরা ও স্টিকার শিটের জন্য সেরা',
    barHeightMm: 15,
    titleFontPx: 11,
    metaFontPx: 9.5,
    codeFontPt: 7.5,
  },
  '4x9': {
    id: '4x9',
    cols: 4,
    rows: 9,
    labelEn: 'Compact (4×9 • 36/page)',
    labelBn: 'কম্প্যাক্ট (৪×৯ • ৩৬টি/পাতা)',
    descEn: 'High density A4 sheet for smaller product packs',
    descBn: 'ছোট প্যাকেটের জন্য বেশি সংখ্যক বারকোড লেবেল',
    barHeightMm: 11.5,
    titleFontPx: 9.5,
    metaFontPx: 8.5,
    codeFontPt: 6.5,
  },
};

function renderLabelTextStripDataUrl(params: {
  storeLine: string;
  productName: string;
  priceLine: string;
  widthMm: number;
  heightMm: number;
  showStoreName: boolean;
  showPrice: boolean;
}): string {
  const pxPerMm = 14; // ~355 DPI crisp canvas for Bengali & English text
  const w = Math.max(40, Math.round(params.widthMm * pxPerMm));
  const h = Math.max(20, Math.round(params.heightMm * pxPerMm));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  const fontStack =
    '"Noto Sans Bengali", "Hind Siliguri", "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const padX = Math.round(w * 0.04);
  const maxTextW = w - padX * 2;

  const drawFittedText = (
    text: string,
    y: number,
    fontPx: number,
    weight: string,
    color: string
  ) => {
    let size = fontPx;
    ctx.fillStyle = color;
    while (size > 12) {
      ctx.font = `${weight} ${size}px ${fontStack}`;
      if (ctx.measureText(text).width <= maxTextW) break;
      size -= 1;
    }
    ctx.font = `${weight} ${size}px ${fontStack}`;
    let display = text;
    if (ctx.measureText(display).width > maxTextW) {
      while (
        display.length > 3 &&
        ctx.measureText(`${display}…`).width > maxTextW
      ) {
        display = display.slice(0, -1);
      }
      display = `${display}…`;
    }
    ctx.fillText(display, w / 2, y);
  };

  if (params.showStoreName && params.showPrice) {
    drawFittedText(
      params.storeLine,
      h * 0.18,
      Math.round(h * 0.19),
      '700',
      '#047857'
    );
    drawFittedText(
      params.productName,
      h * 0.5,
      Math.round(h * 0.27),
      '800',
      '#0F172A'
    );
    drawFittedText(
      params.priceLine,
      h * 0.82,
      Math.round(h * 0.25),
      '800',
      '#00965E'
    );
  } else if (params.showStoreName) {
    drawFittedText(
      params.storeLine,
      h * 0.28,
      Math.round(h * 0.22),
      '700',
      '#047857'
    );
    drawFittedText(
      params.productName,
      h * 0.68,
      Math.round(h * 0.31),
      '800',
      '#0F172A'
    );
  } else if (params.showPrice) {
    drawFittedText(
      params.productName,
      h * 0.34,
      Math.round(h * 0.31),
      '800',
      '#0F172A'
    );
    drawFittedText(
      params.priceLine,
      h * 0.75,
      Math.round(h * 0.29),
      '800',
      '#00965E'
    );
  } else {
    drawFittedText(
      params.productName,
      h * 0.52,
      Math.round(h * 0.38),
      '800',
      '#0F172A'
    );
  }

  return canvas.toDataURL('image/png');
}

async function loadStoreLogoImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 1500);
      img.onload = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(img);
        }
      };
      img.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      };
      img.src = '/assets/drawable/ic_siaam_store_logo.png';
    } catch {
      resolve(null);
    }
  });
}

function renderPdfHeaderBannerDataUrl(
  titleText: string,
  metaText: string,
  logoImg: HTMLImageElement | null = null
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 2200;
  canvas.height = 110;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let textStartX = 8;
  if (logoImg) {
    try {
      ctx.drawImage(logoImg, 8, 12, 68, 68);
      textStartX = 92;
    } catch {
      textStartX = 8;
    }
  }

  const fontStack =
    '"Noto Sans Bengali", "Hind Siliguri", "Segoe UI", system-ui, -apple-system, sans-serif';

  ctx.fillStyle = '#064E3B';
  ctx.font = `800 36px ${fontStack}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleText, textStartX, 48);

  ctx.fillStyle = '#475569';
  ctx.font = `600 26px ${fontStack}`;
  ctx.textAlign = 'right';
  ctx.fillText(metaText, canvas.width - 8, 48);

  ctx.strokeStyle = '#CBEAD9';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.lineTo(canvas.width, 96);
  ctx.stroke();

  return canvas.toDataURL('image/png');
}

const CrispBarcodeSvg: React.FC<{
  encoded: EncodedBarcode;
  className?: string;
}> = ({ encoded, className = '' }) => {
  const quietModules = 11;
  const viewBoxW = encoded.totalModules + quietModules * 2;
  const viewBoxH = 44;

  return (
    <svg
      viewBox={`0 0 ${viewBoxW} ${viewBoxH}`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={`block bg-white ${className}`}
      aria-label={`Barcode ${encoded.value}`}
    >
      <rect x={0} y={0} width={viewBoxW} height={viewBoxH} fill="#FFFFFF" />
      {encoded.bars.map((bar, idx) => (
        <rect
          key={idx}
          x={quietModules + bar.start}
          y={0}
          width={bar.width}
          height={viewBoxH}
          fill="#000000"
        />
      ))}
    </svg>
  );
};

export const BarcodePrintView: React.FC<BarcodePrintViewProps> = ({
  products,
  strings,
  language,
  onBack,
}) => {
  const isBengali = language === AppLanguage.BENGALI;

  // Resolve canonical barcodes identically to saved Product Details & A4 PDF
  const canonicalBarcodes = useMemo(
    () => resolveCanonicalBarcodesForProducts(products),
    [products]
  );

  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => {
      const slA = canonicalBarcodes.slByProductId.get(a.id) || 0;
      const slB = canonicalBarcodes.slByProductId.get(b.id) || 0;
      return slA - slB;
    });
  }, [products, canonicalBarcodes]);

  const productSlMap = canonicalBarcodes.slByProductId;

  const categories = useMemo(() => {
    const set = new Set<string>();
    sortedProducts.forEach((p) => {
      if (p.category?.trim()) set.add(p.category.trim());
    });
    return ['All', ...Array.from(set)];
  }, [sortedProducts]);

  // Controls & Selection State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [layoutPresetId, setLayoutPresetId] = useState<LayoutPresetId>('3x7');
  const [customCols, setCustomCols] = useState<number>(2);
  const [customRows, setCustomRows] = useState<number>(6);
  const [customColsText, setCustomColsText] = useState<string>('2');
  const [customRowsText, setCustomRowsText] = useState<string>('6');

  const applyCustomGrid = () => {
    const parsedCols = parseInt(customColsText, 10);
    const parsedRows = parseInt(customRowsText, 10);
    const nextCols = Math.min(
      8,
      Math.max(1, Number.isNaN(parsedCols) ? customCols || 1 : parsedCols)
    );
    const nextRows = Math.min(
      16,
      Math.max(1, Number.isNaN(parsedRows) ? customRows || 1 : parsedRows)
    );
    setCustomCols(nextCols);
    setCustomRows(nextRows);
    setCustomColsText(String(nextCols));
    setCustomRowsText(String(nextRows));
    setLayoutPresetId('custom');
    setPreviewPage(1);
  };
  const [showStoreName, setShowStoreName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<'PREVIEW' | 'SELECT'>(
    'PREVIEW'
  );
  const [previewPage, setPreviewPage] = useState(1);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Selected product copies map: undefined => 1 copy (default ALL products selected!)
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(
    () => new Set()
  );
  const [copiesByProductId, setCopiesByProductId] = useState<
    Record<string, number>
  >({});

  const getProductCopies = (productId: string): number => {
    if (deselectedIds.has(productId)) return 0;
    const custom = copiesByProductId[productId];
    return typeof custom === 'number' && custom >= 1 ? custom : 1;
  };

  const toggleProductSelected = (productId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
    setPreviewPage(1);
  };

  const updateProductCopies = (productId: string, nextCopies: number) => {
    if (nextCopies <= 0) {
      setDeselectedIds((prev) => {
        const next = new Set(prev);
        next.add(productId);
        return next;
      });
      return;
    }
    const clamped = Math.min(99, Math.max(1, nextCopies));
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      next.delete(productId);
      return next;
    });
    setCopiesByProductId((prev) => ({ ...prev, [productId]: clamped }));
    setPreviewPage(1);
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedProducts.filter((p) => {
      const sl = productSlMap.get(p.id) || 1;
      const matchesCat =
        selectedCategory === 'All' || p.category === selectedCategory;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        String(sl) === q.replace('#', '');
      return matchesCat && matchesSearch;
    });
  }, [sortedProducts, productSlMap, searchQuery, selectedCategory]);

  const handleSelectAllFiltered = () => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      filteredProducts.forEach((p) => next.delete(p.id));
      return next;
    });
    setPreviewPage(1);
  };

  const handleClearAllFiltered = () => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      filteredProducts.forEach((p) => next.add(p.id));
      return next;
    });
    setPreviewPage(1);
  };

  const handleResetOneEach = () => {
    setDeselectedIds(new Set());
    setCopiesByProductId({});
    setPreviewPage(1);
  };

  // Precompute encoded Code 128 barcodes for all products using canonical values
  const encodedByProductId = useMemo(() => {
    const map = new Map<string, EncodedBarcode>();
    sortedProducts.forEach((p) => {
      const sl = productSlMap.get(p.id) || 1;
      const canonical = canonicalBarcodes.barcodeByProductId.get(p.id);
      map.set(
        p.id,
        encodeCode128(
          canonical?.value || p.barcode || '',
          sl,
          canonical?.isAutoFallback || false
        )
      );
    });
    return map;
  }, [sortedProducts, productSlMap, canonicalBarcodes]);

  // Expand selected products × copies into flat label list for A4 pagination
  interface PrintableLabel {
    key: string;
    product: Product;
    sl: number;
    encoded: EncodedBarcode;
  }

  const printableLabels = useMemo<PrintableLabel[]>(() => {
    const list: PrintableLabel[] = [];
    for (const p of sortedProducts) {
      const count = getProductCopies(p.id);
      if (count <= 0) continue;
      const sl = productSlMap.get(p.id) || 1;
      const encoded =
        encodedByProductId.get(p.id) || encodeCode128(p.barcode || '', sl);
      for (let c = 0; c < count; c++) {
        list.push({
          key: `${p.id}-${c}`,
          product: p,
          sl,
          encoded,
        });
      }
    }
    return list;
  }, [sortedProducts, deselectedIds, copiesByProductId, productSlMap, encodedByProductId]);

  const selectedProductCount = useMemo(
    () => sortedProducts.filter((p) => !deselectedIds.has(p.id)).length,
    [sortedProducts, deselectedIds]
  );

  const preset = useMemo<LayoutPreset>(() => {
    if (layoutPresetId !== 'custom') {
      return LAYOUT_PRESETS[layoutPresetId];
    }
    const cols = Math.min(8, Math.max(1, customCols || 1));
    const rows = Math.min(16, Math.max(1, customRows || 1));
    const perPage = cols * rows;
    const estCellH = (272 - 2.2 * (rows - 1)) / rows;
    return {
      id: 'custom',
      cols,
      rows,
      labelEn: `Custom (${cols}×${rows} • ${perPage}/page)`,
      labelBn: `কাস্টম (${toBengaliDigits(cols, language)}×${toBengaliDigits(rows, language)} • ${toBengaliDigits(perPage, language)}টি/পাতা)`,
      descEn: `Custom A4 grid layout (${cols} columns × ${rows} rows per page)`,
      descBn: `কাস্টম A4 গ্রিড (${toBengaliDigits(cols, language)} কলাম × ${toBengaliDigits(rows, language)} সারি)`,
      barHeightMm: Number(
        Math.max(6.5, Math.min(26, estCellH * 0.42)).toFixed(1)
      ),
      titleFontPx: Math.max(
        8,
        Math.min(14, Number((estCellH * 0.29).toFixed(1)))
      ),
      metaFontPx: Math.max(
        7,
        Math.min(12, Number((estCellH * 0.24).toFixed(1)))
      ),
      codeFontPt: Math.max(
        5.5,
        Math.min(10, Number((estCellH * 0.2).toFixed(1)))
      ),
    };
  }, [layoutPresetId, customCols, customRows, language]);
  const labelsPerPage = preset.cols * preset.rows;

  const pages = useMemo<PrintableLabel[][]>(() => {
    if (printableLabels.length === 0) return [];
    const chunks: PrintableLabel[][] = [];
    for (let i = 0; i < printableLabels.length; i += labelsPerPage) {
      chunks.push(printableLabels.slice(i, i + labelsPerPage));
    }
    return chunks;
  }, [printableLabels, labelsPerPage]);

  const safeCurrentPage =
    pages.length === 0 ? 1 : Math.min(previewPage, pages.length);
  const currentPageLabels = pages[safeCurrentPage - 1] || [];

  // Download Razor-Sharp Vector A4 PDF
  const handleDownloadA4Pdf = async () => {
    if (printableLabels.length === 0 || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth(); // 210mm
      const pageH = pdf.internal.pageSize.getHeight(); // 297mm

      const marginX = 9;
      const topHeaderY = 7;
      const gridTopY = 17;
      const bottomMarginY = 8;
      const gapX = 2.5;
      const gapY = 2.2;

      const usableW = pageW - marginX * 2;
      const usableH = pageH - gridTopY - bottomMarginY;

      const cellW = (usableW - gapX * (preset.cols - 1)) / preset.cols;
      const cellH = (usableH - gapY * (preset.rows - 1)) / preset.rows;

      const stampDate = new Date().toLocaleDateString(
        isBengali ? 'bn-BD' : 'en-US',
        { year: 'numeric', month: 'short', day: 'numeric' }
      );

      // Cache rendered text strips per unique product ID so 100 copies draw instantly
      const textStripCache = new Map<string, string>();
      const logoImg = await loadStoreLogoImage();

      const padInnerX = 2;
      const padTop = cellH < 24 ? 0.9 : 1.4;
      const codeNumAreaH = cellH < 24 ? 3.1 : 3.8;
      const padBottom = cellH < 24 ? 0.8 : 1.2;
      const textAreaW = cellW - padInnerX * 2;
      const maxBarH = preset.barHeightMm;
      const reservedBarTotal = maxBarH + codeNumAreaH + padBottom + 1.2;
      const textAreaH = Math.max(
        4.8,
        Math.min(cellH * 0.42, cellH - padTop - reservedBarTotal)
      );
      const barcodeH = Math.max(
        5.5,
        cellH - padTop - textAreaH - codeNumAreaH - padBottom - 1
      );

      for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
        if (pageIdx > 0) pdf.addPage();

        // Crisp Page Header Banner (supports Bengali & English + mini Store Logo)
        const headerImg = renderPdfHeaderBannerDataUrl(
          `${strings.appName} — ${
            isBengali ? 'প্রোডাক্ট বারকোড শিট (A4)' : 'Product Barcodes Sheet (A4)'
          }`,
          `${stampDate}  •  ${
            isBengali
              ? `পৃষ্ঠা ${toBengaliDigits(pageIdx + 1, language)}/${toBengaliDigits(
                  pages.length,
                  language
                )}`
              : `Page ${pageIdx + 1}/${pages.length}`
          }`,
          logoImg
        );
        if (headerImg) {
          pdf.addImage(headerImg, 'PNG', marginX, topHeaderY, usableW, 8.5);
        }

        const pageItems = pages[pageIdx];
        for (let idx = 0; idx < pageItems.length; idx++) {
          const item = pageItems[idx];
          const col = idx % preset.cols;
          const row = Math.floor(idx / preset.cols);

          const x = marginX + col * (cellW + gapX);
          const y = gridTopY + row * (cellH + gapY);

          // Pure white label background
          pdf.setFillColor(255, 255, 255);
          pdf.rect(x, y, cellW, cellH, 'F');

          // Optional faint dashed cut border outside quiet zone
          if (showCutGuides) {
            pdf.setDrawColor(203, 213, 225);
            pdf.setLineWidth(0.2);
            pdf.rect(x, y, cellW, cellH, 'S');
          }

          // Top Text Strip (Store + Product Name + Sell Price ৳)
          let textImg = textStripCache.get(item.product.id);
          if (!textImg) {
            const priceLabel = `৳${toBengaliDigits(
              formatMoney(item.product.sellPrice),
              language
            )} / ${item.product.unit}`;
            textImg = renderLabelTextStripDataUrl({
              storeLine: strings.appName,
              productName: item.product.name,
              priceLine: priceLabel,
              widthMm: textAreaW,
              heightMm: textAreaH,
              showStoreName,
              showPrice,
            });
            textStripCache.set(item.product.id, textImg);
          }

          if (textImg) {
            pdf.addImage(
              textImg,
              'PNG',
              x + padInnerX,
              y + padTop,
              textAreaW,
              textAreaH
            );
          }

          // Pure Vector Code 128 Barcode with ISO Quiet Zones (>= 11 modules each side)
          const quietModules = 11;
          const fullModules = item.encoded.totalModules + quietModules * 2;
          const maxAvailBarW = cellW - padInnerX * 2;
          const moduleW = Math.min(
            preset.cols === 1 ? 1.05 : 0.62,
            maxAvailBarW / fullModules
          );
          const renderedTotalW = fullModules * moduleW;
          const barcodeStartX = x + (cellW - renderedTotalW) / 2;
          const barcodeStartY = y + padTop + textAreaH + 0.6;

          // Ensure pure white background under quiet zone + bars
          pdf.setFillColor(255, 255, 255);
          pdf.rect(
            barcodeStartX,
            barcodeStartY,
            renderedTotalW,
            barcodeH,
            'F'
          );

          // Draw merged solid black vector bars
          pdf.setFillColor(0, 0, 0);
          for (const bar of item.encoded.bars) {
            pdf.rect(
              barcodeStartX + (quietModules + bar.start) * moduleW,
              barcodeStartY,
              bar.width * moduleW,
              barcodeH,
              'F'
            );
          }

          // Crisp human-readable ASCII barcode number directly below bars
          pdf.setFont('courier', 'bold');
          pdf.setFontSize(preset.codeFontPt);
          pdf.setTextColor(15, 23, 42);
          pdf.text(
            item.encoded.value,
            x + cellW / 2,
            barcodeStartY + barcodeH + codeNumAreaH - 0.8,
            { align: 'center' }
          );
        }
      }

      const fileStamp = new Date().toISOString().slice(0, 10);
      pdf.save(`Siaam_Store_Barcodes_A4_${fileStamp}.pdf`);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Direct Native A4 Print via hidden iframe with crisp vector SVG barcodes
  const handlePrintA4 = () => {
    if (printableLabels.length === 0) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }

    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const pagesHtml = pages
      .map((pageItems, pIdx) => {
        const cellsHtml = pageItems
          .map((item) => {
            const quietModules = 11;
            const vbW = item.encoded.totalModules + quietModules * 2;
            const barsSvg = item.encoded.bars
              .map(
                (b) =>
                  `<rect x="${quietModules + b.start}" y="0" width="${b.width}" height="44" fill="#000000" />`
              )
              .join('');

            const priceStr = `৳${toBengaliDigits(
              formatMoney(item.product.sellPrice),
              language
            )} / ${item.product.unit}`;

            return `
              <div class="label-cell ${showCutGuides ? 'with-cut' : ''}">
                ${
                  showStoreName
                    ? `<div class="store-line">${esc(strings.appName)}</div>`
                    : ''
                }
                <div class="prod-name">${esc(item.product.name)}</div>
                ${showPrice ? `<div class="price-line">${esc(priceStr)}</div>` : ''}
                <div class="barcode-wrap">
                  <svg viewBox="0 0 ${vbW} 44" preserveAspectRatio="none" shape-rendering="crispEdges">
                    <rect x="0" y="0" width="${vbW}" height="44" fill="#FFFFFF" />
                    ${barsSvg}
                  </svg>
                </div>
                <div class="code-text">${esc(item.encoded.value)}</div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="a4-page">
            <div class="page-head">
              <div style="display:flex;align-items:center;gap:6px;">
                <img src="/assets/drawable/ic_siaam_store_logo.png" alt="Siaam Store" width="18" height="18" style="width:18px;height:18px;object-fit:contain;border-radius:4px;" />
                <strong>${esc(strings.appName)} — ${esc(
          isBengali ? 'প্রোডাক্ট বারকোড শিট (A4)' : 'Product Barcodes (A4)'
        )}</strong>
              </div>
              <span>${pIdx + 1} / ${pages.length}</span>
            </div>
            <div class="label-grid">${cellsHtml}</div>
          </div>
        `;
      })
      .join('');

    doc.open();
    doc.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${esc(strings.appName)} Barcodes A4</title>
          <style>
            @page { size: A4 portrait; margin: 8mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            body { margin: 0; padding: 0; font-family: "Noto Sans Bengali", "Segoe UI", system-ui, sans-serif; background: #fff; color: #0f172a; }
            .a4-page { width: 100%; page-break-after: always; }
            .a4-page:last-child { page-break-after: auto; }
            .page-head { display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: #064E3B; border-bottom: 1px solid #CBEAD9; padding-bottom: 3px; margin-bottom: 6px; }
            .label-grid {
              display: grid;
              grid-template-columns: repeat(${preset.cols}, minmax(0, 1fr));
              gap: 2.2mm;
            }
            .label-cell {
              background: #ffffff;
              padding: 1.6mm 2mm;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: space-between;
              text-align: center;
              break-inside: avoid;
              min-height: ${Math.max(14, Math.floor((262 - 2.2 * (preset.rows - 1)) / preset.rows))}mm;
            }
            .label-cell.with-cut { border: 0.35pt dashed #CBD5E1; border-radius: 3px; }
            .store-line { font-size: ${
              preset.rows >= 9 || preset.cols >= 4 ? '7px' : '8px'
            }; font-weight: 700; color: #047857; line-height: 1.1; }
            .prod-name { font-size: ${preset.titleFontPx}px; font-weight: 800; color: #0F172A; line-height: 1.15; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .price-line { font-size: ${preset.metaFontPx}px; font-weight: 800; color: #00965E; line-height: 1.1; }
            .barcode-wrap { width: 100%; background: #ffffff; margin: 1mm 0 0.5mm; }
            .barcode-wrap svg { width: 100%; height: ${preset.barHeightMm}mm; display: block; }
            .code-text { font-family: "Courier New", monospace; font-size: ${Math.max(6.5, Math.min(11, Number((preset.codeFontPt + 1).toFixed(1))))}px; font-weight: 700; letter-spacing: 0.08em; color: #0F172A; line-height: 1; }
          </style>
        </head>
        <body>${pagesHtml}</body>
      </html>
    `);
    doc.close();

    iframe.contentWindow?.focus();
    window.setTimeout(() => {
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1500);
    }, 250);
  };

  return (
    <div className="max-w-4xl lg:max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 pt-3 pb-10 space-y-3">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border-[1.5px] border-[#9FD9BC] dark:border-slate-700 shadow-sm overflow-hidden">
        {/* Decorated Top Title & Primary Actions Band */}
        <div className="p-3.5 sm:p-4 bg-gradient-to-r from-emerald-50/85 via-white to-teal-50/60 dark:from-slate-800 dark:via-slate-800 dark:to-slate-800/90 border-b border-[#D5EFE1] dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border-[1.5px] border-[#B7E4CC] dark:border-slate-700 text-xs font-extrabold text-[#00965E] hover:border-[#00965E] shadow-2xs cursor-pointer shrink-0 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isBengali ? 'টুলস' : 'Back'}</span>
              </button>

              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#00965E] to-[#047857] border border-emerald-400/50 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Barcode className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight truncate">
                  {strings.menuBarcodePrint}
                </h1>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {strings.menuBarcodePrintSub}
                </p>
              </div>
            </div>

            {/* Primary A4 PDF Download & Direct Print Buttons */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={printableLabels.length === 0}
                onClick={handlePrintA4}
                className="flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-700 border-[1.5px] border-slate-300 dark:border-slate-600 text-slate-800 dark:text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs disabled:opacity-50 cursor-pointer transition"
              >
                <Printer className="w-4 h-4 text-[#00965E]" />
                <span>{isBengali ? 'প্রিন্ট (A4)' : 'Print A4'}</span>
              </button>

              <button
                type="button"
                disabled={printableLabels.length === 0 || isGeneratingPdf}
                onClick={handleDownloadA4Pdf}
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00965E] to-[#047857] hover:from-[#057A50] hover:to-[#065F46] border-[1.5px] border-[#007A4C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer transition"
              >
                <FileDown className="w-4 h-4" />
                <span>
                  {isGeneratingPdf
                    ? isBengali
                      ? 'তৈরি হচ্ছে...'
                      : 'Generating...'
                    : isBengali
                    ? 'A4 PDF ডাউনলোড'
                    : 'Download A4 PDF'}
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="p-3.5 sm:p-4 space-y-3">
          {/* Summary KPI Strip — Iconed & Bordered */}
          <div className="grid grid-cols-3 gap-2">
            <div className="px-2.5 py-2 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/35 border-[1.5px] border-[#B7E4CC] dark:border-emerald-800/75 shadow-2xs flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">
                  {isBengali ? 'নির্বাচিত পণ্য' : 'Selected Products'}
                </span>
                <span className="w-6 h-6 rounded-lg bg-white dark:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700 text-[#00965E] dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <PackageCheck className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="text-sm sm:text-base font-black text-[#00965E] dark:text-[#34D399] tabular-nums">
                {toBengaliDigits(selectedProductCount, language)} /{' '}
                {toBengaliDigits(sortedProducts.length, language)}
              </span>
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-teal-50/50 dark:bg-teal-950/25 border-[1.5px] border-teal-200 dark:border-teal-800/70 shadow-2xs flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">
                  {isBengali ? 'মোট বারকোড লেবেল' : 'Total Labels'}
                </span>
                <span className="w-6 h-6 rounded-lg bg-white dark:bg-teal-900/60 border border-teal-200 dark:border-teal-700 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <Tags className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="text-sm sm:text-base font-black text-slate-900 dark:text-white tabular-nums">
                {toBengaliDigits(printableLabels.length, language)}
              </span>
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border-[1.5px] border-slate-200 dark:border-slate-700 shadow-2xs flex flex-col justify-between gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">
                  {isBengali ? 'মোট A4 পাতা' : 'A4 Pages'}
                </span>
                <span className="w-6 h-6 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Files className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="text-sm sm:text-base font-black text-slate-900 dark:text-white tabular-nums">
                {toBengaliDigits(pages.length, language)}
              </span>
            </div>
          </div>

          {/* Layout Preset + Label Display Options — Bordered & Iconed Sub-Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
            {/* A4 Grid Configuration Panel */}
            <div className="lg:col-span-7 rounded-xl border-[1.5px] border-[#CBEAD9] dark:border-slate-700 bg-emerald-50/35 dark:bg-slate-900/45 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-md bg-white dark:bg-slate-800 border border-[#B7E4CC] dark:border-slate-600 text-[#00965E] flex items-center justify-center">
                    <Grid2x2 className="w-3 h-3" />
                  </span>
                  <span>{isBengali ? 'A4 গ্রিড লেআউট' : 'A4 Grid Layout'}</span>
                </span>
                <span className="text-[10.5px] font-bold text-[#047857] dark:text-emerald-300 tabular-nums">
                  {isBengali ? preset.labelBn : preset.labelEn}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Option 1: Select Grid (all existing presets) */}
                <div
                  className={`inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-lg border-[1.5px] transition ${
                    layoutPresetId !== 'custom'
                      ? 'bg-[#00965E] text-white border-[#007A4C] shadow-2xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600 hover:border-[#00965E]/60'
                  }`}
                >
                  <Layers
                    className={`w-3.5 h-3.5 shrink-0 ${
                      layoutPresetId !== 'custom'
                        ? 'text-emerald-100'
                        : 'text-[#00965E]'
                    }`}
                  />
                  <select
                    aria-label={isBengali ? 'গ্রিড বাছাই করুন' : 'Select Grid'}
                    value={
                      layoutPresetId === 'custom' ? '__select__' : layoutPresetId
                    }
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next !== '__select__') {
                        setLayoutPresetId(next as FixedLayoutPresetId);
                        setPreviewPage(1);
                      }
                    }}
                    className="bg-transparent pr-1.5 text-[11px] font-extrabold cursor-pointer focus:outline-none"
                  >
                    {layoutPresetId === 'custom' && (
                      <option
                        value="__select__"
                        className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white"
                      >
                        {isBengali ? 'গ্রিড বাছাই করুন' : 'Select Grid'}
                      </option>
                    )}
                    {(
                      [
                        '1x5',
                        '1x7',
                        '1x10',
                        '2x5',
                        '3x7',
                        '4x9',
                      ] as FixedLayoutPresetId[]
                    ).map((pid) => {
                      const item = LAYOUT_PRESETS[pid];
                      return (
                        <option
                          key={pid}
                          value={pid}
                          className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white"
                        >
                          {isBengali ? item.labelBn : item.labelEn}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Option 2: Custom Columns × Rows Grid with Go/Submit Button */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    applyCustomGrid();
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-extrabold border-[1.5px] transition ${
                    layoutPresetId === 'custom'
                      ? 'bg-[#00965E] text-white border-[#007A4C] shadow-2xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600 hover:border-[#00965E]/60'
                  }`}
                >
                  <SlidersHorizontal
                    className={`w-3.5 h-3.5 shrink-0 ${
                      layoutPresetId === 'custom'
                        ? 'text-emerald-100'
                        : 'text-[#00965E]'
                    }`}
                  />
                  <span>{isBengali ? 'কাস্টম:' : 'Custom:'}</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    inputMode="numeric"
                    aria-label={isBengali ? 'কলাম সংখ্যা' : 'Columns count'}
                    value={customColsText}
                    onChange={(e) => setCustomColsText(e.target.value)}
                    className={`w-10 px-1 py-0.5 rounded text-center text-[11px] font-black tabular-nums focus:outline-none ${
                      layoutPresetId === 'custom'
                        ? 'bg-white text-slate-900'
                        : 'bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-white'
                    }`}
                  />
                  <span className="font-black">×</span>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    inputMode="numeric"
                    aria-label={isBengali ? 'সারি সংখ্যা' : 'Rows count'}
                    value={customRowsText}
                    onChange={(e) => setCustomRowsText(e.target.value)}
                    className={`w-10 px-1 py-0.5 rounded text-center text-[11px] font-black tabular-nums focus:outline-none ${
                      layoutPresetId === 'custom'
                        ? 'bg-white text-slate-900'
                        : 'bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-white'
                    }`}
                  />
                  <button
                    type="submit"
                    className={`ml-0.5 px-2.5 py-0.5 rounded-md text-[11px] font-black inline-flex items-center gap-1 cursor-pointer transition ${
                      layoutPresetId === 'custom'
                        ? 'bg-white text-[#007A4C] hover:bg-emerald-50 shadow-2xs'
                        : 'bg-[#00965E] text-white hover:bg-[#057A50] shadow-2xs'
                    }`}
                  >
                    <span>{isBengali ? 'প্রয়োগ' : 'Go'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </form>
              </div>
            </div>

            {/* Label Display Options Panel */}
            <div className="lg:col-span-5 rounded-xl border-[1.5px] border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/45 p-2.5 space-y-2">
              <div className="flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 text-[#00965E] flex items-center justify-center">
                  <Tag className="w-3 h-3" />
                </span>
                <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                  {isBengali ? 'লেবেল তথ্য অপশন' : 'Label Content Options'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    [
                      showPrice,
                      () => setShowPrice((v) => !v),
                      isBengali ? 'দাম (৳)' : 'Price (৳)',
                      Tag,
                    ],
                    [
                      showStoreName,
                      () => setShowStoreName((v) => !v),
                      isBengali ? 'দোকানের নাম' : 'Store Name',
                      Store,
                    ],
                    [
                      showCutGuides,
                      () => setShowCutGuides((v) => !v),
                      isBengali ? 'কাটার দাগ' : 'Cut Lines',
                      Scissors,
                    ],
                  ] as const
                ).map(([enabled, toggle, label, OptionIcon], idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={toggle}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold border-[1.5px] inline-flex items-center gap-1.5 cursor-pointer transition ${
                      enabled
                        ? 'bg-white dark:bg-emerald-950/60 border-[#00965E] text-[#007A4C] dark:text-emerald-300 shadow-2xs'
                        : 'bg-white/70 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    <OptionIcon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        enabled ? 'text-[#00965E]' : 'text-slate-400'
                      }`}
                    />
                    <span>{label}</span>
                    {enabled ? (
                      <Check className="w-3 h-3 text-[#00965E]" />
                    ) : (
                      <Square className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Camera Scannability Note — Iconed & Bordered */}
          <div className="px-3 py-2.5 rounded-xl bg-gradient-to-r from-emerald-50/90 to-teal-50/40 dark:from-emerald-950/35 dark:to-slate-900/50 border-[1.5px] border-[#B7E4CC] dark:border-emerald-800/80 flex items-center gap-2.5 text-[11px] font-semibold text-[#064E3B] dark:text-emerald-200">
            <span className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-[#B7E4CC] dark:border-emerald-700 text-[#00965E] flex items-center justify-center shrink-0 shadow-2xs">
              <ScanLine className="w-4 h-4" />
            </span>
            <span className="leading-snug">
              {isBengali
                ? 'Code 128 ভেক্টর বারকোড ও পর্যাপ্ত ফাঁকা বর্ডার (Quiet Zone) দিয়ে তৈরি — iOS, Android ও যেকোনো মোবাইল ক্যামেরা/POS স্ক্যানারে নিখুঁতভাবে স্ক্যান হবে।'
                : 'Generated with crisp vector Code 128 bars & full quiet zones — scans accurately with iOS, Android & any mobile barcode camera or POS scanner.'}
            </span>
          </div>
        </div>
      </div>

      {/* Mobile View Toggle: A4 Sheet Preview | Select Products */}
      <div className="lg:hidden grid grid-cols-2 gap-1.5 bg-white dark:bg-slate-800 p-1 rounded-xl border border-[#CBEAD9] dark:border-slate-700">
        <button
          type="button"
          onClick={() => setMobilePanel('PREVIEW')}
          className={`py-2 px-3 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            mobilePanel === 'PREVIEW'
              ? 'bg-[#00965E] text-white shadow-2xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{isBengali ? 'A4 প্রিভিউ' : 'A4 Preview'}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel('SELECT')}
          className={`py-2 px-3 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            mobilePanel === 'SELECT'
              ? 'bg-[#00965E] text-white shadow-2xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <ListChecks className="w-3.5 h-3.5" />
          <span>
            {isBengali ? 'পণ্য ও সংখ্যা' : 'Products & Copies'} (
            {toBengaliDigits(selectedProductCount, language)})
          </span>
        </button>
      </div>

      {/* Workspace: Product Selector (Left) + Live A4 Barcode Sheet Preview (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Product Selection & Copy Count Panel */}
        <div
          className={`${
            mobilePanel === 'SELECT' ? 'block' : 'hidden'
          } lg:block lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl border-[1.5px] border-[#CBEAD9] dark:border-slate-700 p-3 space-y-2.5 shadow-2xs`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
              {isBengali ? 'সকল যোগ করা পণ্য' : 'All Added Products'}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10.5px] font-extrabold text-[#00965E] cursor-pointer"
              >
                {isBengali ? 'সব নির্বাচন' : 'Select All'}
              </button>
              <button
                type="button"
                onClick={handleClearAllFiltered}
                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-[10.5px] font-bold text-slate-600 dark:text-slate-200 cursor-pointer"
              >
                {isBengali ? 'বাদ দিন' : 'Clear'}
              </button>
              <button
                type="button"
                onClick={handleResetOneEach}
                title={isBengali ? 'সবগুলো ১ কপি করুন' : 'Reset all to 1 copy'}
                className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#00965E] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isBengali
                    ? 'নাম, বারকোড বা #নং খুঁজুন...'
                    : 'Search name, barcode or #SL...'
                }
                className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-[#CBEAD9] dark:border-slate-700 text-xs font-semibold focus:border-[#00965E] focus:outline-none dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="max-w-[130px] py-1.5 px-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-[#CBEAD9] dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? (isBengali ? 'সব ক্যাটাগরি' : 'All') : cat}
                </option>
              ))}
            </select>
          </div>

          {/* Products List */}
          {filteredProducts.length === 0 ? (
            <div className="py-8 text-center text-xs font-bold text-slate-400">
              {isBengali ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}
            </div>
          ) : (
            <div className="max-h-[58vh] lg:max-h-[64vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700 pr-0.5">
              {filteredProducts.map((product) => {
                const sl = productSlMap.get(product.id) || 1;
                const copies = getProductCopies(product.id);
                const isSelected = copies > 0;
                const encoded =
                  encodedByProductId.get(product.id) ||
                  encodeCode128(product.barcode || '', sl);

                return (
                  <div
                    key={product.id}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleProductSelected(product.id)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#00965E] shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-[#00965E]/30 text-[9.5px] font-black text-[#00965E] shrink-0">
                            #{toBengaliDigits(sl, language)}
                          </span>
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {product.name}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                            {encoded.value}
                          </span>
                          {encoded.isAutoFallback && (
                            <span className="px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-[9px] font-bold">
                              Auto SKU
                            </span>
                          )}
                          <span>•</span>
                          <span className="font-bold text-[#00965E]">
                            ৳{toBengaliDigits(formatMoney(product.sellPrice), language)}
                          </span>
                        </div>
                      </div>
                    </button>

                    {/* Copies Stepper */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateProductCopies(product.id, copies - 1)}
                        className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                        title={isBengali ? 'কপি কমান' : 'Decrease copies'}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center text-xs font-black text-slate-900 dark:text-white">
                        {toBengaliDigits(copies, language)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateProductCopies(product.id, copies + 1)}
                        className="w-6 h-6 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#00965E] flex items-center justify-center cursor-pointer"
                        title={isBengali ? 'কপি বাড়ান' : 'Increase copies'}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live A4 Sheet Preview Panel */}
        <div
          className={`${
            mobilePanel === 'PREVIEW' ? 'block' : 'hidden'
          } lg:block lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border-[1.5px] border-[#CBEAD9] dark:border-slate-700 p-3 space-y-2.5 shadow-2xs`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
                {isBengali ? 'লাইভ A4 প্রিন্ট প্রিভিউ' : 'Live A4 Sheet Preview'}
              </h2>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {isBengali ? preset.descBn : preset.descEn}
              </p>
            </div>

            {pages.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  {toBengaliDigits(safeCurrentPage, language)} /{' '}
                  {toBengaliDigits(pages.length, language)}
                </span>
                <button
                  type="button"
                  disabled={safeCurrentPage >= pages.length}
                  onClick={() =>
                    setPreviewPage((p) => Math.min(pages.length, p + 1))
                  }
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {pages.length === 0 ? (
            <div className="py-16 text-center space-y-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              <Barcode className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-500">
                {sortedProducts.length === 0
                  ? isBengali
                    ? 'এখনো কোনো পণ্য যোগ করা হয়নি।'
                    : 'No products added yet.'
                  : isBengali
                  ? 'A4 প্রিভিউ দেখতে অন্তত ১টি পণ্য নির্বাচন করুন।'
                  : 'Select at least 1 product to preview A4 barcode sheet.'}
              </p>
            </div>
          ) : (
            <div className="bg-slate-100 dark:bg-slate-900 p-2 sm:p-3 rounded-xl overflow-x-auto">
              {/* Crisp White A4 Canvas */}
              <div className="bg-white text-slate-900 rounded-lg shadow-md border border-slate-200 p-3 sm:p-4 mx-auto space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#CBEAD9] pb-1.5 text-[10px] sm:text-xs">
                  <span className="font-black text-[#064E3B] inline-flex items-center gap-1.5">
                    <img
                      src="/assets/drawable/ic_siaam_store_logo.png"
                      alt="Siaam Store"
                      width={18}
                      height={18}
                      className="w-4 h-4 sm:w-5 sm:h-5 rounded-xs object-contain shrink-0"
                    />
                    <span>
                      {strings.appName} —{' '}
                      {isBengali ? 'প্রোডাক্ট বারকোড (A4)' : 'Product Barcodes (A4)'}
                    </span>
                  </span>
                  <span className="font-bold text-slate-500">
                    {isBengali
                      ? `পৃষ্ঠা ${toBengaliDigits(
                          safeCurrentPage,
                          language
                        )} / ${toBengaliDigits(pages.length, language)}`
                      : `Page ${safeCurrentPage} / ${pages.length}`}
                  </span>
                </div>

                <div
                  className="grid gap-1.5 sm:gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${preset.cols}, minmax(0, 1fr))`,
                  }}
                >
                  {currentPageLabels.map((item) => (
                    <div
                      key={item.key}
                      className={`bg-white p-1.5 sm:p-2 flex flex-col items-center justify-between text-center ${
                        showCutGuides
                          ? 'border border-dashed border-slate-300 rounded-md'
                          : ''
                      }`}
                    >
                      {showStoreName && (
                        <span className="text-[8px] sm:text-[9px] font-bold text-[#047857] leading-tight truncate max-w-full">
                          {strings.appName}
                        </span>
                      )}
                      <span className="text-[10px] sm:text-[11px] font-extrabold text-slate-900 leading-tight truncate max-w-full">
                        {item.product.name}
                      </span>
                      {showPrice && (
                        <span className="text-[9px] sm:text-[10px] font-extrabold text-[#00965E] leading-tight">
                          ৳
                          {toBengaliDigits(
                            formatMoney(item.product.sellPrice),
                            language
                          )}{' '}
                          / {item.product.unit}
                        </span>
                      )}

                      {/* Pure crisp vector SVG barcode on pure white background */}
                      <div className="w-full bg-white py-1">
                        <CrispBarcodeSvg
                          encoded={item.encoded}
                          className={`w-full ${
                            preset.barHeightMm >= 20
                              ? 'h-12 sm:h-14'
                              : preset.barHeightMm >= 14
                              ? 'h-9 sm:h-11'
                              : preset.barHeightMm >= 10
                              ? 'h-7 sm:h-9'
                              : 'h-6 sm:h-7'
                          }`}
                        />
                      </div>

                      <span className="font-mono text-[8.5px] sm:text-[9.5px] font-bold tracking-wider text-slate-900 leading-none">
                        {item.encoded.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
