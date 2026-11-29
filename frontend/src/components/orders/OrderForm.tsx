"use client";

import { PRODUCTION_STAGES } from '../../utils/productionStages';
import { evaluate } from 'mathjs';
import React, { useEffect, useState, useMemo } from 'react';
import { useForm, useFieldArray, Controller } from 'react-hook-form';
import { usePriceCalculator } from '../../hooks/usePriceCalculator';
import { useAuthStore } from '../../stores/useAuthStore';
import { useRouter } from 'next/navigation';
import Select from 'react-select';
import CreatableSelect from 'react-select/creatable';
import { parseMaterial, extractSheetSize } from '../../utils/parseMaterial';
import { calculatePaperDivision, compareProductSizes } from '../../utils/paperSizes';
import CalculationHelpBadge from '../common/CalculationHelpBadge';
import TemplateCatalogModal from './TemplateCatalogModal';
import {
  getKonicaTariff,
  KonicaSubtype,
  parseGrammage,
  parseSidesFromColor,
  normalizeKonicaSize,
  KonicaTariffResult
} from '../../utils/konicaPricing';

interface OrderFormValues {
  // 1. Үндсэн
  customer_name: string;
  phone: string;
  company_name?: string;
  company_registry?: string;
  order_type?: string;
  lead_source?: string;
  deadline: string;
  product_name: string;
  category: string;
  total_qty: number;
  size: string;
  sub_size: string;
  custom_width?: number;
  custom_height?: number;
  needs_design: boolean;
  design_status: string;
  design_cost: number;
  is_urgent: boolean;
  sales_person_name: string;
  notes: string;
  binding_type?: string;
  has_printed_endpaper?: boolean;
  has_super_cover?: boolean;

  // 2. Өнгө
  cover_color: string;
  inner_color: string;

  // 3. Хавчуурга
  has_bookmark: string;

  // 4. Нүүр
  total_pages: number;
  print_cost: number;

  // 5. Материал
  materials: {
    material_name: string; size: string; print_size: string; press_sheet: string;
    base_qty: number; extra_qty: number; total_qty: number; divide_by: number;
    sheet_qty: number; unit_cost: number; notes: string; is_cover?: boolean;
    is_manual_size?: boolean;
    is_manual_base?: boolean;
    is_manual_extra?: boolean;
    is_manual_plates?: boolean;
    is_standalone_ctp?: boolean;
  }[];

  // 6. Ажиллагаа
  operations: {
    operation_name: string;
    qty: number;
    unit_cost: number;
    notes: string;
    is_manual?: boolean;
    is_pricing?: boolean;
    is_post_profit?: boolean;
    production_stage?: string;
  }[];

  // 8. Гадуур ажил
  outsourced: { job_name: string; contractor_name?: string; qty: number; unit_cost: number; notes: string }[];

  // 8. Санхүү
  profit_margin: number;
  payment_method_1: string;
  payment_percent_1: number;
  payment_method_2: string;
  payment_percent_2: number;
  has_vat: boolean;
  manual_unit_price?: number | null;
  finance_notes: string;
  status: string;
  next_process: string;
}


// helpers for folding algorithm
function popcount(n: number) {
  let count = 0;
  let val = Math.floor(n);
  while (val > 0) {
    count += val & 1;
    val >>= 1;
  }
  return count;
}


function normalizeBinding(bt?: string): string {
  const s = (bt || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('хөөсөн')) return 'Хатуу хавтастай';
  if (s.includes('хөндлөн')) return 'Хөндлөн хатуу хавтастай';
  if (s.includes('хатуу суурь')) return 'Хатуу суурьтай';
  if (s.includes('зөөлөн суурь')) return 'Зөөлөн суурьтай';
  if (s.includes('хатуу')) return 'Хатуу хавтастай';
  if (s.includes('зөөлөн')) return 'Зөөлөн хавтастай';
  if (s.includes('супер')) return 'Супер хавтастай';
  if (s.includes('блок')) return 'Блокон оёо';
  if (s.includes('үдээс')) return 'Үдээстэй';
  if (s.includes('наалт')) return 'Наалттай';
  return (bt || '').trim();
}

function getCoverLogic(size: string, bindingType?: string, coverRules: any[] = []) {
  const s = size?.trim().toUpperCase() || '';
  const normalizedBt = normalizeBinding(bindingType);
  const btLower = normalizedBt.toLowerCase();

  if (coverRules && coverRules.length > 0) {
    const rule = coverRules.find((r: any) =>
      r.size?.trim().toUpperCase() === s &&
      (normalizeBinding(r.binding).toLowerCase() === btLower || r.binding?.trim().toLowerCase() === btLower)
    );
    if (rule) return { pressSheet: rule.press_sheet, divideBy: rule.divide_by, printSize: rule.print_size };
  }

  const isSoftOrBlock = btLower === 'наалттай' || btLower === 'блокон оёо';
  if (s === 'A4' && isSoftOrBlock) return { pressSheet: 1.0, divideBy: 6, printSize: 'A3' };
  if (s === 'A4' && btLower === 'үдээстэй') return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };
  if (s === 'A5' && isSoftOrBlock) return { pressSheet: 0.5, divideBy: 5, printSize: 'B3' };
  if (s === 'A5' && btLower === 'үдээстэй') return { pressSheet: 0.25, divideBy: 4, printSize: 'A2' };
  if (s === 'B5' && isSoftOrBlock) return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };
  if (s === 'B5' && btLower === 'үдээстэй') return { pressSheet: 0.5, divideBy: 5, printSize: 'B3' };
  if (s === 'B4' && isSoftOrBlock) return { pressSheet: 0.5, divideBy: 3, printSize: 'B2' };
  if (s === 'B4' && btLower === 'үдээстэй') return { pressSheet: 0.5, divideBy: 2, printSize: 'B2' };
  if (s === 'A6' && isSoftOrBlock) return { pressSheet: 0.25, divideBy: 4, printSize: 'A2' };
  if (s === 'A6' && btLower === 'үдээстэй') return { pressSheet: 0.125, divideBy: 4, printSize: 'A2' };
  if (s === 'B6' && isSoftOrBlock) return { pressSheet: 0.25, divideBy: 4, printSize: 'A2' };
  if (s === 'B6' && btLower === 'үдээстэй') return { pressSheet: 0.25, divideBy: 5, printSize: 'B3' };

  // Hardcover (Хатуу хавтас) fallbacks
  if (s === 'A5' && btLower === 'хатуу хавтастай') return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };
  if (s === 'B5' && btLower === 'хатуу хавтастай') return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };
  if (s === 'A4' && btLower === 'хатуу хавтастай') return { pressSheet: 1.0, divideBy: 5, printSize: 'B3' };
  if (s === 'B4' && btLower === 'хатуу хавтастай') return { pressSheet: 1.0, divideBy: 4, printSize: 'A1' };
  if (s === 'B6' && btLower === 'хатуу хавтастай') return { pressSheet: 1.0, divideBy: 6, printSize: '440x320' };

  // Landscape Hardcover (Хөндлөн хатуу хавтас) fallbacks
  if (s === 'A4' && btLower === 'хөндлөн хатуу хавтастай') return { pressSheet: 1.0, divideBy: 3, printSize: 'B2' };
  if (s === 'A5' && btLower === 'хөндлөн хатуу хавтастай') return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };
  if (s === 'B5' && btLower === 'хөндлөн хатуу хавтастай') return { pressSheet: 0.5, divideBy: 4, printSize: 'A2' };

  // Super Cover (Супер хавтас) fallbacks
  if (s === 'A5' && btLower === 'супер хавтастай') return { pressSheet: 1.0, divideBy: 6, printSize: 'B3' };
  if (s === 'B5' && btLower === 'супер хавтастай') return { pressSheet: 1.0, divideBy: 6, printSize: '594x280' };
  if (s === 'A4' && btLower === 'супер хавтастай') return { pressSheet: 1.0, divideBy: 3, printSize: '720x380' };
  if (s === 'B4' && btLower === 'супер хавтастай') return { pressSheet: 1.0, divideBy: 2, printSize: 'B2' };

  return null;
}


function calculateSetups(pressSheet: number, divisions: number) {
  const fullSheets = Math.floor(pressSheet);
  const fraction = pressSheet - fullSheets;
  if (fraction === 0) return fullSheets;
  const fractionLeaves = Math.round(fraction * divisions);
  const fractionalSetups = popcount(fractionLeaves);
  return fullSheets + fractionalSetups;
}

function getMaterialType(matName?: string, notes?: string): {
  isAux: boolean;
  type: 'cardboard' | 'endpaper_plain' | 'endpaper_printed' | 'endpaper_super' | 'super_cover' | 'capital' | 'ribbon' | 'strap' | 'coating' | 'ctp' | 'liderin' | 'spiral_wire' | 'stand_lining' | 'none';
  isNonPrinted: boolean;
} {
  const n = (matName || '').toLowerCase();
  const note = (notes || '').toLowerCase();

  if (n.includes('хавтан') || n.includes('ctp') || note.includes('хавтан') || note.includes('ctp')) {
    return { isAux: true, type: 'ctp', isNonPrinted: true };
  }
  if (n.includes('лидерин') || note.includes('лидерин')) {
    return { isAux: true, type: 'liderin', isNonPrinted: true };
  }
  if (n.includes('нуруу') || note.includes('нуруу') || n.includes('спираль нуруу') || note.includes('спираль нуруу')) {
    return { isAux: true, type: 'spiral_wire', isNonPrinted: true };
  }
  if (note.includes('под') || note.includes('дотор наалт') || note.includes('суурийн дотор') || n.includes('под')) {
    return { isAux: true, type: 'stand_lining', isNonPrinted: true };
  }
  const isHardcoverCardboard =
    note.includes('хатуу хавтас') ||
    note.includes('хатуу картон') ||
    n.includes('хатуу хавтасны картон') ||
    n.includes('хатуу картон') ||
    n.includes('саарал картон') ||
    n.includes('суурь картон') ||
    (n.includes('картон 2') && !n.includes('250гр') && !n.includes('200гр') && !n.includes('350гр') && !n.includes('хайрцаг'));

  if (isHardcoverCardboard) {
    return { isAux: true, type: 'cardboard', isNonPrinted: true };
  }
  if (note.includes('супер хавтас') || n.includes('супер хавтас')) {
    if (n.includes('форзац') || note.includes('форзац') || n.includes('157гр') || note.includes('157гр')) {
      return { isAux: true, type: 'endpaper_super', isNonPrinted: true };
    }
    return { isAux: true, type: 'super_cover', isNonPrinted: false };
  }
  if (n.includes('форзац') || note.includes('форзац')) {
    if (n.includes('супер') || note.includes('супер')) {
      return { isAux: true, type: 'endpaper_super', isNonPrinted: true };
    }
    if (n.includes('хэвлэлтэй') || note.includes('хэвлэлтэй')) {
      return { isAux: true, type: 'endpaper_printed', isNonPrinted: false };
    }
    return { isAux: true, type: 'endpaper_plain', isNonPrinted: true };
  }
  if (n.includes('капитал') || note.includes('капитал')) {
    return { isAux: true, type: 'capital', isNonPrinted: true };
  }
  if (n.includes('хавчуурга') || note.includes('хавчуурга')) {
    return { isAux: true, type: 'ribbon', isNonPrinted: true };
  }
  if (n.includes('оосор') || note.includes('оосор')) {
    return { isAux: true, type: 'strap', isNonPrinted: true };
  }
  if (n.includes('бүрэлт') || note.includes('бүрэлт')) {
    return { isAux: true, type: 'coating', isNonPrinted: false };
  }

  return { isAux: false, type: 'none', isNonPrinted: false };
}

function getSpiralLoops(size?: string): number {
  const s = (size || '').toUpperCase().trim();
  if (s.startsWith('A4')) return 34;
  if (s.startsWith('B5') || s.includes('240') || s.includes('160')) return 25;
  if (s.startsWith('A5')) return 24;
  if (s.startsWith('A3')) return 48;
  if (s.startsWith('A2')) return 56;
  return 25;
}

function normalizeCtpSize(s?: string): '65x55' | '74.5x60.5' | '76x60.5' {
  if (!s) return '76x60.5';
  const clean = s.trim().replace('*', 'x');
  if (clean === '65x55') return '65x55';
  if (clean === '74.5x60.5') return '74.5x60.5';
  if (clean === '76x60.5') return '76x60.5';
  if (clean.includes('65')) return '65x55';
  if (clean.includes('74.5')) return '74.5x60.5';
  return '76x60.5';
}

const CTP_PLATE_SIZE_OPTIONS: { value: '65x55' | '74.5x60.5' | '76x60.5'; label: string }[] = [
  { value: '65x55', label: '65x55 (6,800₮)' },
  { value: '74.5x60.5', label: '74.5x60.5 (8,800₮)' },
  { value: '76x60.5', label: '76x60.5 (8,800₮)' }
];

export function calculateCoatingMakeready(
  baseQty: number,
  operations: Array<{ operation_name?: string }> = [],
  materialNotes?: string
): number {
  const hasVarnish = operations.some(o => {
    const name = (o.operation_name || '').toLowerCase();
    return name.includes('лак');
  }) || (materialNotes || '').toLowerCase().includes('лак');

  if (hasVarnish) {
    return 60; // Лактай бүрэлт: үргэлж 60 хадаас
  }

  const hasEmboss = operations.some(o => {
    const name = (o.operation_name || '').toLowerCase();
    return name.includes('эмбосс');
  }) || (materialNotes || '').toLowerCase().includes('эмбосс');

  if (hasEmboss) {
    return baseQty > 3000 ? 50 : 40; // Эмбосс бүрэлт: <=3000 -> 40, >3000 -> 50
  }

  // Энгийн бүрэлт: <=3000 -> 20, >3000 -> 50
  return baseQty > 3000 ? 50 : 20;
}

export function getCoatingCoefficient(sizeOrPrintSize?: string): number {
  if (!sizeOrPrintSize) return 0.004;
  const s = sizeOrPrintSize.toLowerCase();
  if (s.includes('54') || s.includes('b2')) return 0.007;
  if (s.includes('44') || s.includes('a2')) return 0.006;
  if (s.includes('36') || s.includes('a3') || s.includes('b3') || s.includes('b4')) return 0.004;
  return 0.004;
}

export function getCoatingWidthFromPrintSize(printSize?: string): '36 см' | '44 см' | '54 см' {
  if (!printSize) return '36 см';
  const ps = printSize.toUpperCase();
  if (ps === 'B2') return '54 см';
  if (ps === 'A2') return '44 см';
  return '36 см';
}

export const COATING_OPTIONS = [
  { value: 'Бүрэлт гялгар Хятад 36 см', label: 'Бүрэлт гялгар Хятад 36 см' },
  { value: 'Бүрэлт гялгар Хятад 44 см', label: 'Бүрэлт гялгар Хятад 44 см' },
  { value: 'Бүрэлт гялгар Хятад 54 см', label: 'Бүрэлт гялгар Хятад 54 см' },
  { value: 'Бүрэлт матт Хятад 36 см', label: 'Бүрэлт матт Хятад 36 см' },
  { value: 'Бүрэлт матт Хятад 44 см', label: 'Бүрэлт матт Хятад 44 см' },
  { value: 'Бүрэлт матт Хятад 54 см', label: 'Бүрэлт матт Хятад 54 см' },
  { value: 'Бүрэлт Илгэн Со 44 см', label: 'Бүрэлт Илгэн Со 44 см' },
  { value: 'Бүрэлт гялгар/эмбосстой Со 36см', label: 'Бүрэлт гялгар/эмбосстой Со 36см' },
  { value: 'Бүрэлт матт/эмбосстой Со 36см', label: 'Бүрэлт матт/эмбосстой Со 36см' },
  { value: 'Бүрэлт матт/эмбосстой Со 44см', label: 'Бүрэлт матт/эмбосстой Со 44см' },
] as const;

function getSuperCoverSpecs(size?: string) {
  const s = (size || 'A5').toUpperCase();
  if (s.includes('B5')) {
    return { coverDiv: 6, coverPrintSize: '594x280', endpaperDiv: 10 };
  } else if (s.includes('A4')) {
    return { coverDiv: 3, coverPrintSize: '720x380', endpaperDiv: 8 };
  } else if (s.includes('B4')) {
    return { coverDiv: 2, coverPrintSize: 'B2', endpaperDiv: 5 };
  } else {
    // A5 default
    return { coverDiv: 6, coverPrintSize: 'B3', endpaperDiv: 16 };
  }
}

function getHardcoverAuxiliarySpecs(size?: string) {
  const s = (size || 'A5').toUpperCase();
  if (s === 'B5' || s.includes('240') || s.includes('160')) {
    return {
      cardboardDiv: 18,
      standCardboardDiv: 7,
      standLiningDiv: 7,
      endpaperDiv: 5,
      endpaperPrinted: { printSize: 'B3', pressSheet: '1.0', divBy: 5, extra: 100, baseMultiplier: 1.0 },
      headbandDiv: 16,
      ribbonLength: 0.33,
      opName: 'Хатуу хавтас (B5)'
    };
  } else if (s === 'A4') {
    return {
      cardboardDiv: 14,
      standCardboardDiv: 6,
      standLiningDiv: 6,
      endpaperDiv: 4,
      endpaperPrinted: { printSize: 'B3', pressSheet: '1.0', divBy: 4, extra: 100, baseMultiplier: 1.0 },
      headbandDiv: 14,
      ribbonLength: 0.38,
      opName: 'Хатуу хавтас (A4)'
    };
  } else if (s === 'B4') {
    return {
      cardboardDiv: 9,
      standCardboardDiv: 4,
      standLiningDiv: 4,
      endpaperDiv: 2,
      endpaperPrinted: { printSize: 'B2', pressSheet: '1.0', divBy: 2, extra: 100, baseMultiplier: 1.0 },
      headbandDiv: 12,
      ribbonLength: 0.44,
      opName: 'Хатуу хавтас (B4)'
    };
  } else if (s === 'B6') {
    return {
      cardboardDiv: 36,
      standCardboardDiv: 16,
      standLiningDiv: 16,
      endpaperDiv: 2,
      endpaperPrinted: { printSize: 'B2', pressSheet: '0.25', divBy: 2, extra: 100, baseMultiplier: 0.25 },
      headbandDiv: 28,
      ribbonLength: 0.22,
      opName: 'Хатуу хавтас (B6)'
    };
  } else {
    return {
      cardboardDiv: 28,
      standCardboardDiv: 12,
      standLiningDiv: 12,
      endpaperDiv: 8,
      endpaperPrinted: { printSize: 'A2', pressSheet: '0.5', divBy: 4, extra: 100, baseMultiplier: 0.5 },
      headbandDiv: 25,
      ribbonLength: 0.30,
      opName: 'Хатуу хавтас (A5)'
    };
  }
}


function getDefaultPrintSize(category?: string, productSize?: string, isCover?: boolean, bindingType?: string, coverRules?: any[]): string {
  const cat = (category || '').trim();
  if (!cat) return '';
  const s = (productSize || 'A5').trim().toUpperCase();
  const bt = (bindingType || '').trim();

  if (cat === 'Түргэн хэвлэл' || cat === 'Түргэн хэвлэл Konica') {
    const sLower = (productSize || '').toLowerCase();
    if (sLower.includes('6')) return 'А3 (6 гарах)';
    if (sLower.includes('480') || sLower.includes('320') || sLower.includes('5')) return '480х320 (А0-оос 5 гарна)';
    if (sLower.includes('a4') || sLower.includes('а4')) return 'А4';
    return 'А3 (8 гарах)';
  }
  if (cat === 'Тор' || cat === 'Цаасан тор') return 'B2';
  if (cat === 'Нэрийн хуудас') return 'A2';

  if (isCover) {
    const coverLogic = getCoverLogic(s, bt, coverRules);
    if (coverLogic?.printSize) return coverLogic.printSize;
  }

  if (s.startsWith('B')) {
    // Хар номны B5, B6 хэмжээ нь Ryobi жижиг офсет машин (B3 хэмжээ)-аар хэвлэгдэнэ
    if (cat === 'Ном хар' && (s === 'B5' || s === 'B6')) {
      return 'B3';
    }
    return 'B2';
  }
  return 'A2';
}

function getDefaultColorsForCategory(category?: string): { coverColor: string; innerColor: string } {
  const cat = (category || '').trim();
  if (!cat) return { coverColor: '', innerColor: '' };
  // Digital / non-offset categories
  if (['Түргэн хэвлэл Konica', 'Даралт', 'Промо', 'Түргэн хэвлэл'].includes(cat)) {
    return { coverColor: '', innerColor: '' };
  }
  // 4+4 / 4+4 multi-page & 2-sided books
  if (['Сэтгүүл', 'Ном өнгөт', 'Танилцуулга', 'Брошур'].includes(cat)) {
    return { coverColor: '4+4', innerColor: '4+4' };
  }
  // 4+0 / 1+1 books & notebooks
  if (['Ном хар', 'Дэвтэр'].includes(cat)) {
    return { coverColor: '4+0', innerColor: '1+1' };
  }
  // Newspaper
  if (cat === 'Сонин') {
    return { coverColor: '4+4', innerColor: '4+4' };
  }
  // Calendar
  if (cat === 'Календар' || cat === 'Календарь') {
    return { coverColor: '4+0', innerColor: '4+4' };
  }
  // 2-sided single sheet / fold products
  if (['Зурагт хуудас', 'Урилга', 'Нэрийн хуудас', 'Меню'].includes(cat)) {
    return { coverColor: '4+4', innerColor: '4+4' };
  }
  // Carbonless form
  if (cat === 'Хортой маягт') {
    return { coverColor: '1+0', innerColor: '1+0' };
  }
  // All other offset categories (Постер, Бланк, Албан бланк, Хавтас, Дугтуй, Тор, Цаасан тор, Шошго, Хайрцаг, Стикер, Сертификат, Билет, Маягт, Дахин хэвлэлт, Бусад, etc.)
  return { coverColor: '4+0', innerColor: '4+0' };
}

function getDefaultSizeForCategory(category?: string): string {
  const cat = (category || '').trim();
  if (!cat) return '';
  if (cat === 'Түргэн хэвлэл' || cat === 'Түргэн хэвлэл Konica') return 'А3 (8 гарах)';
  if (cat === 'Постер') return 'A2';
  if (['Сэтгүүл', 'Танилцуулга', 'Брошур', 'Бланк', 'Албан бланк', 'Хавтас', 'Сертификат'].includes(cat)) return 'A4';
  if (cat === 'Сонин') return 'A3';
  if (cat === 'Дугтуй') return 'DL';
  if (cat === 'Нэрийн хуудас') return '90x50';
  if (cat === 'Тор' || cat === 'Цаасан тор') return 'Тор 24х32х8 (Дэлгээс: 64х44см)';
  return 'A5';
}

function isCoverMaterial(m: any): boolean {
  if (!m) return false;
  if (m.is_cover === true || m.is_cover === 1 || m.is_cover === 'true') return true;
  if (typeof m.notes === 'string' && (m.notes.toLowerCase().includes('хавтас') || m.notes.startsWith('Хавтас'))) return true;
  return false;
}

function isInnerPageMaterial(m: any, category?: string, productCategories: any[] = []): boolean {
  if (!m || isCoverMaterial(m) || m.is_cover) return false;
  const aux = getMaterialType(m.material_name, m.notes);
  if (aux.isNonPrinted || aux.isAux || aux.type === 'coating' || aux.type === 'strap' || aux.type === 'ctp') {
    return false;
  }
  const cat = (category || '').trim();
  if (!cat) return false;
  if (productCategories && productCategories.length > 0) {
    const catConfig = productCategories.find((c: any) => c.name === cat);
    if (catConfig && !catConfig.has_pages) {
      return false;
    }
  }
  const nonPageCategories = [
    'Бланк', 'Даралт', 'Зурагт хуудас', 'Түргэн хэвлэл Konica', 'Тор',
    'Цаасан тор', 'Хортой маягт', 'Шошго', 'Маягт',
    'Хавтас', 'Дугтуй', 'Урилга', 'Нэрийн хуудас', 'Дахин хэвлэлт',
    'Промо', 'Билет', 'Бусад',
    'Брошур', 'Постер', 'Сертификат', 'Хайрцаг', 'Стикер', 'Албан бланк', 'Түргэн хэвлэл'
  ];
  if (nonPageCategories.includes(cat)) {
    return false;
  }
  return true;
}

function calculateInnerPressSheet(totalPages: number, printSize: string, productSize: string): number {
  if (totalPages <= 0 || !printSize || !productSize) return 0;
  const divs = calculatePaperDivision(printSize, productSize);
  const pagesPerSheet = divs * 2;
  if (pagesPerSheet <= 0) return 0;
  return totalPages / pagesPerSheet;
}

const compactSelectStyles = {
  control: (base: any) => ({
    ...base,
    background: 'white',
    borderRadius: '6px',
    borderColor: '#cbd5e1',
    minHeight: '34px',
    height: '34px',
    maxHeight: '34px',
    boxSizing: 'border-box',
    fontSize: '12.8px',
    boxShadow: 'none',
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    '&:hover': { borderColor: '#94a3b8' }
  }),
  valueContainer: (base: any) => ({
    ...base,
    height: '100%',
    padding: '0 8px',
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    overflow: 'hidden',
    boxSizing: 'border-box'
  }),
  placeholder: (base: any) => ({
    ...base,
    margin: 0,
    padding: 0,
    fontSize: '12.8px',
    lineHeight: '32px',
    color: '#94a3b8',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'flex',
    alignItems: 'center'
  }),
  singleValue: (base: any) => ({
    ...base,
    margin: 0,
    padding: 0,
    fontSize: '12.8px',
    lineHeight: '32px',
    color: '#0f172a',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'flex',
    alignItems: 'center'
  }),
  input: (base: any) => ({
    ...base,
    margin: 0,
    padding: 0,
    border: 0,
    background: 'transparent',
    boxShadow: 'none',
    outline: 0
  }),
  indicatorsContainer: (base: any) => ({ ...base, height: '100%', display: 'flex', alignItems: 'center', flexShrink: 0 }),
  indicatorSeparator: () => ({ display: 'none' }),
  dropdownIndicator: (base: any) => ({ ...base, padding: '0 6px', color: '#64748b', display: 'flex', alignItems: 'center' }),
  clearIndicator: (base: any) => ({ ...base, padding: '0 4px', display: 'flex', alignItems: 'center' }),
  menu: (base: any) => ({ ...base, zIndex: 99999 }),
  menuPortal: (base: any) => ({ ...base, zIndex: 99999 })
};

const tableSelectStyles = {
  control: (base: any) => ({
    ...base,
    background: 'white',
    borderRadius: '4px',
    borderColor: '#cbd5e1',
    minHeight: '28px',
    height: '28px',
    maxHeight: '28px',
    boxSizing: 'border-box',
    fontSize: '11.5px',
    boxShadow: 'none',
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    '&:hover': { borderColor: '#94a3b8' }
  }),
  valueContainer: (base: any) => ({
    ...base,
    height: '100%',
    padding: '0 6px',
    display: 'grid',
    gridTemplateColumns: '0 min-content',
    alignItems: 'center',
    overflow: 'hidden',
    boxSizing: 'border-box',
    minWidth: 0,
    flex: '1 1 auto'
  }),
  placeholder: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    fontSize: '11.5px',
    lineHeight: '26px',
    color: '#94a3b8',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'block',
    minWidth: 0,
    maxWidth: '100%'
  }),
  singleValue: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    fontSize: '11.5px',
    lineHeight: '26px',
    color: '#0f172a',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'block',
    minWidth: 0,
    maxWidth: '100%'
  }),
  input: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    border: 0,
    background: 'transparent',
    boxShadow: 'none',
    outline: 0,
    minWidth: 0
  }),
  indicatorsContainer: (base: any) => ({ ...base, height: '100%', display: 'flex', alignItems: 'center', flexShrink: 0 }),
  indicatorSeparator: () => ({ display: 'none' }),
  dropdownIndicator: (base: any) => ({ ...base, padding: '0 3px', color: '#64748b', display: 'flex', alignItems: 'center' }),
  clearIndicator: (base: any) => ({ ...base, padding: '0 3px', display: 'flex', alignItems: 'center' }),
  groupHeading: (base: any) => ({
    ...base,
    fontSize: '10.5px',
    fontWeight: 700,
    color: '#475569',
    backgroundColor: '#f8fafc',
    padding: '3px 6px',
    margin: 0,
    borderBottom: '1px solid #e2e8f0',
    textTransform: 'none'
  }),
  menu: (base: any) => ({ ...base, zIndex: 99999 }),
  menuPortal: (base: any) => ({ ...base, zIndex: 99999 })
};

const printSizeSelectStyles = {
  container: (base: any) => ({ ...base, width: '100%', maxWidth: '100%' }),
  control: (base: any, state: any) => ({
    ...base,
    width: '100%',
    maxWidth: '100%',
    background: state?.isDisabled ? '#f1f5f9' : 'white',
    borderRadius: '4px',
    borderColor: '#cbd5e1',
    minHeight: '28px',
    height: '28px',
    maxHeight: '28px',
    boxSizing: 'border-box',
    fontSize: '11px',
    fontWeight: 600,
    color: '#1e293b',
    boxShadow: 'none',
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    '&:hover': { borderColor: '#94a3b8' }
  }),
  valueContainer: (base: any) => ({
    ...base,
    height: '100%',
    padding: '0 2px',
    display: 'grid',
    gridTemplateColumns: '0 min-content',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    boxSizing: 'border-box',
    minWidth: 0,
    flex: '1 1 auto'
  }),
  placeholder: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    fontSize: '10.5px',
    lineHeight: '26px',
    textAlign: 'center',
    color: '#94a3b8',
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
    maxWidth: '100%'
  }),
  singleValue: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    fontWeight: 600,
    color: '#0f172a',
    textAlign: 'center',
    fontSize: '11px',
    lineHeight: '26px',
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
    maxWidth: '100%'
  }),
  input: (base: any) => ({
    ...base,
    gridArea: '1 / 1 / 2 / 3',
    margin: 0,
    padding: 0,
    border: 0,
    background: 'transparent',
    boxShadow: 'none',
    outline: 0,
    minWidth: 0
  }),
  indicatorsContainer: (base: any) => ({ ...base, height: '100%', display: 'flex', alignItems: 'center', paddingRight: '1px' }),
  indicatorSeparator: () => ({ display: 'none' }),
  dropdownIndicator: (base: any) => ({ ...base, padding: '0 1px', width: '12px', color: '#64748b', display: 'flex', alignItems: 'center' }),
  clearIndicator: () => ({ display: 'none' }),
  menu: (base: any) => ({ ...base, zIndex: 99999, minWidth: '85px', width: 'max-content' }),
  menuPortal: (base: any) => ({ ...base, zIndex: 99999 })
};

const tableInputStyle: React.CSSProperties = {
  width: '100%',
  minWidth: '35px',
  height: '28px',
  minHeight: '28px',
  maxHeight: '28px',
  lineHeight: '26px',
  padding: '0 5px',
  border: '1px solid #cbd5e1',
  borderRadius: '4px',
  fontSize: '11.5px',
  boxSizing: 'border-box'
};

const SectionCard = ({ id, step, title, sub, icon, theme, actions, children }: any) => {
  const [collapsed, setCollapsed] = React.useState(false);
  const themeClass = theme ? `erp-card--${theme}` : '';
  return (
    <section className={`erp-card ${themeClass} ${collapsed ? 'collapsed' : ''}`} id={id}>
      <div className="erp-card-head" onClick={() => setCollapsed(!collapsed)}>
        <div className="erp-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <div className="step-badge">{step}</div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: '13.8px', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
              {icon && <span className="section-icon">{icon}</span>}
              <span>{title}</span>
            </h2>
            {sub && <div className="sub" style={{ fontSize: '11.5px', color: 'var(--muted-2)', fontWeight: 500, marginTop: '1px' }}>{sub}</div>}
          </div>
        </div>
        <div
          className="erp-card-actions"
          style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}
          onClick={(e) => {
            e.stopPropagation();
            if (collapsed) setCollapsed(false);
          }}
        >
          {actions}
          <div
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed(!collapsed);
            }}
            style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', padding: '2px' }}
            title={collapsed ? 'Дэлгэх' : 'Хураах'}
          >
            <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '16px', height: '16px', color: 'var(--muted-2)', transition: 'transform .2s' }}>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </div>
        </div>
      </div>
      <div className="erp-card-body">
        {children}
      </div>
    </section>
  );
};

const SectionNavRibbon = () => {
  const scrollToSection = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="erp-section-nav-ribbon" title="Хэсэг хооронд шууд шилжих">
      <a href="#sec1" onClick={(e) => scrollToSection(e, 'sec1')} className="nav-pill nav-pill--blue">
        🤝 1. Харилцагч
      </a>
      <a href="#sec2" onClick={(e) => scrollToSection(e, 'sec2')} className="nav-pill nav-pill--purple">
        📋 2. Захиалга
      </a>
      <a href="#sec3" onClick={(e) => scrollToSection(e, 'sec3')} className="nav-pill nav-pill--cyan">
        ⚙️ 3-5. Технологи
      </a>
      <a href="#sec6" onClick={(e) => scrollToSection(e, 'sec6')} className="nav-pill nav-pill--emerald">
        📦 6. Материал
      </a>
      <a href="#sec7" onClick={(e) => scrollToSection(e, 'sec7')} className="nav-pill nav-pill--amber">
        🏭 7. Ажиллагаа
      </a>
      <a href="#sec8" onClick={(e) => scrollToSection(e, 'sec8')} className="nav-pill nav-pill--rose">
        🚚 8. Гадуур
      </a>
      <a href="#rail-summary" onClick={(e) => scrollToSection(e, 'rail-summary')} className="nav-pill nav-pill--slate">
        💰 Үнийн хураангуй
      </a>
    </div>
  );
};

interface BagDimensions {
  height: number;
  width: number;
  gusset: number;
  topFold: number;
  bottomFold: number;
}

const DEFAULT_BAG_DIMS: BagDimensions = {
  height: 32,
  width: 24,
  gusset: 8,
  topFold: 6,
  bottomFold: 6
};

const STANDARD_BAG_PRESETS = [
  { label: '🛍️ А4 Дунд тор (24х32х8 см)', width: 24, height: 32, gusset: 8, topFold: 6, bottomFold: 6, desc: 'Дэлгээс: 64х44 см (B2)' },
  { label: '🛍️ А3 Том тор (30х40х10 см)', width: 30, height: 40, gusset: 10, topFold: 6, bottomFold: 6, desc: 'Дэлгээс: 80х52 см (B1/B2)' },
  { label: '🛍️ А5 Жижиг тор (18х25х7 см)', width: 18, height: 25, gusset: 7, topFold: 5, bottomFold: 5, desc: 'Дэлгээс: 50х35 см (A2)' },
  { label: '🛍️ Хэвтээ тор (32х24х10 см)', width: 32, height: 24, gusset: 10, topFold: 6, bottomFold: 6, desc: 'Дэлгээс: 84х36 см (B1/B2)' },
  { label: '🍾 Дарсны тор (12х36х10 см)', width: 12, height: 36, gusset: 10, topFold: 6, bottomFold: 6, desc: 'Дэлгээс: 44х48 см (A2)' },
  { label: '✏️ Тусгай / Гараар оруулах', width: 24, height: 32, gusset: 8, topFold: 6, bottomFold: 6, desc: 'Өөрийн хэмжээг бичих' },
];

function parseBagDimensions(sizeStr?: string, subSizeStr?: string): BagDimensions {
  const text = `${sizeStr || ''} ${subSizeStr || ''}`;
  if (!text.trim()) return { ...DEFAULT_BAG_DIMS };

  const match = text.match(/(?:Тор\s*)?(\d+(?:\.\d+)?)\s*[хxX*]\s*(\d+(?:\.\d+)?)\s*[хxX*]\s*(\d+(?:\.\d+)?)/i);
  let w = DEFAULT_BAG_DIMS.width;
  let h = DEFAULT_BAG_DIMS.height;
  let g = DEFAULT_BAG_DIMS.gusset;
  let tf = DEFAULT_BAG_DIMS.topFold;
  let bf = DEFAULT_BAG_DIMS.bottomFold;

  if (match) {
    w = parseFloat(match[1]) || w;
    h = parseFloat(match[2]) || h;
    g = parseFloat(match[3]) || g;
  }

  const foldMatch = text.match(/амсар[:\s]*(\d+(?:\.\d+)?).*?ёроол[:\s]*(\d+(?:\.\d+)?)/i) ||
    text.match(/\+(\d+(?:\.\d+)?)\+(\d+(?:\.\d+)?)/);
  if (foldMatch) {
    tf = parseFloat(foldMatch[1]) || tf;
    bf = parseFloat(foldMatch[2]) || bf;
  }

  return { width: w, height: h, gusset: g, topFold: tf, bottomFold: bf };
}

interface MakereadyOptions {
  category?: string;
  isCover?: boolean;
  color?: string;
  isBlackPrint?: boolean;
}

const calculateMakeready = (
  baseQty: number,
  options?: MakereadyOptions | string | boolean
): number => {
  // Дижитал түргэн хэвлэл (Konica) дээр хэвлэлийн хадаас тооцохгүй (AGENTS.md дүрэм А2)
  if (options && typeof options === 'object') {
    if (options.category === 'Түргэн хэвлэл' || options.category === 'Түргэн хэвлэл Konica') {
      return 0;
    }
  } else if (typeof options === 'string' && (options === 'Түргэн хэвлэл' || options === 'Түргэн хэвлэл Konica')) {
    return 0;
  }

  // Determine if it should use Black print (Хар ном / 1-өнгө) table
  let isBlack = false;
  if (typeof options === 'boolean') {
    isBlack = options;
  } else if (typeof options === 'string') {
    isBlack = options === 'Ном хар' || options === 'black';
  } else if (options && typeof options === 'object') {
    if (options.isBlackPrint !== undefined) {
      isBlack = options.isBlackPrint;
    } else if (options.category === 'Ном хар') {
      // In Ном хар, if it's the cover with 4-color print (e.g. 4+0), it's Color.
      // If it's inner pages or 1-color cover, it's Black.
      if (options.isCover) {
        const col = (options.color || '').trim();
        isBlack = col === '1+0' || col === '1+1' || col === '0+1';
      } else {
        isBlack = true;
      }
    } else if (options.category === 'Дэвтэр' && !options.isCover) {
      // Дэвтэрийн дотор хуудас ихэвчлэн 1+1 мөрлөсөн тул хар хэвлэл
      isBlack = true;
    } else if (options.color) {
      const col = options.color.trim();
      isBlack = col === '1+1' || col === '1+0' || col === '0+1';
    }
  }

  if (isBlack) {
    if (baseQty <= 1000) return 60;
    if (baseQty <= 1000) return 80;
    if (baseQty <= 2000) return 100;
    if (baseQty <= 3000) return 150;
    if (baseQty <= 4000) return 180;
    if (baseQty <= 5000) return 200;
    if (baseQty <= 6000) return 220;
    if (baseQty <= 7000) return 250;
    if (baseQty <= 8000) return 280;
    if (baseQty <= 9000) return 310;
    if (baseQty <= 10000) return 350;
    if (baseQty <= 11000) return 380;
    if (baseQty <= 12000) return 400;
    if (baseQty <= 13000) return 420;
    if (baseQty <= 14000) return 450;
    if (baseQty <= 15000) return 480;
    if (baseQty <= 18000) return 500;
    if (baseQty <= 20000) return 520;
    if (baseQty <= 25000) return 600;
    if (baseQty <= 30000) return 700;
    return 800;
  } else {
    // Өнгөт ном ба 4 өнгөт хэвлэл
    if (baseQty <= 1000) return 100;
    if (baseQty <= 2000) return 150;
    if (baseQty <= 3000) return 180;
    if (baseQty <= 4000) return 200;
    if (baseQty <= 5000) return 230;
    if (baseQty <= 6000) return 260;
    if (baseQty <= 7000) return 290;
    if (baseQty <= 8000) return 320;
    if (baseQty <= 9000) return 350;
    if (baseQty <= 10000) return 380;
    if (baseQty <= 11000) return 410;
    if (baseQty <= 12000) return 440;
    if (baseQty <= 13000) return 470;
    if (baseQty <= 14000) return 500;
    if (baseQty <= 15000) return 530;
    if (baseQty <= 18000) return 600;
    if (baseQty <= 20000) return 680;
    if (baseQty <= 25000) return 800;
    if (baseQty <= 30000) return 900;
    return 1000;
  }
};

export default function OrderForm({ initialData, isEdit, orderId, isQuoteMode }: { initialData?: any, isEdit?: boolean, orderId?: number, isQuoteMode?: boolean }) {
  const { token, user } = useAuthStore();
  const router = useRouter();
  const [isExpandedMaterial, setIsExpandedMaterial] = useState(true);
  const [constants, setConstants] = useState<any[]>([]);
  const [coverRules, setCoverRules] = useState<any[]>([]);
  const [productCategories, setProductCategories] = useState<any[]>([]);
  const [masterPrices, setMasterPrices] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [formulas, setFormulas] = useState<any[]>([]);
  const [orderStatuses, setOrderStatuses] = useState<any[]>([]);
  const [bagDims, setBagDims] = useState<BagDimensions>(() => {
    if (initialData) {
      return parseBagDimensions(initialData.size, initialData.sub_size);
    }
    return { ...DEFAULT_BAG_DIMS };
  });
  const [selectedBagPreset, setSelectedBagPreset] = useState<string>('');
  const [konicaSubtype, setKonicaSubtype] = useState<KonicaSubtype>(() => {
    if (initialData) {
      const pName = (initialData.product_name || '').toLowerCase();
      const mName = (initialData.materials?.[0]?.material_name || '').toLowerCase();
      const sName = (initialData.size || '').toLowerCase();
      if (initialData.category === 'Албан бланк' || pName.includes('бланк')) return 'OFFICIAL_BLANK';
      if (initialData.category === 'Нэрийн хуудас' || sName.includes('90x50') || pName.includes('нэрийн')) return 'BUSINESS_CARD';
      if (mName.includes('шар') || pName.includes('хар ном') || mName.includes('номын')) return 'BLACK_BOOK';
      if ((Number(initialData.total_pages) > 1) || pName.includes('хуудастай') || pName.includes('товхимол')) return 'PRINT_MULTI_PAGE';
    }
    return 'PRINT_SHEET';
  });
  const [konicaPaperType, setKonicaPaperType] = useState<string>('300 гр матт цаас');
  const [konicaRoundedCorners, setKonicaRoundedCorners] = useState<boolean>(false);

  const OP_CATEGORIES = [
    { name: 'Хэвлэл', keywords: ['хэвлэгч', 'хэвлэл', 'хальс', 'эх бэлтгэл', 'cd'] },
    { name: 'Угсралт / Оёдол', keywords: ['нугалаа', 'үдээ', 'наалт', 'оёо', 'дэвтэрлэгээ', 'шугамын', 'гараар'] },
    { name: 'Хавтас / Гадаргуу', keywords: ['бүрэлт', 'лак', 'клише', 'эмбосс', 'хатуу хавтас', 'кальк'] },
    { name: 'Зүсэлт / Хэлбэрт', keywords: ['огтлоо', 'хээлэгч', 'сприаль', 'бөгж', 'хэв дарагч', 'суурь', 'шалгах', 'нууцлал', 'тооцогч'] },
    { name: 'Бусад', keywords: [] }
  ];
  const [activeOpCategory, setActiveOpCategory] = useState<string>('Хэвлэл');

  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/constants`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          setConstants(data);
          if (!initialData) {
            const profit = data.find(c => c.type === 'DEFAULT_PROFIT_MARGIN')?.value;
            let defaultProfit = 2.3;
            if (profit) {
              const pNum = Number(profit);
              if (pNum > 100) defaultProfit = pNum / 100;
              else if (pNum > 10) defaultProfit = 2.3;
              else if (pNum > 0) defaultProfit = pNum;
            }
            const deposit = data.find(c => c.type === 'DEFAULT_DEPOSIT_PERCENT')?.value || 50;
            setValue('profit_margin', defaultProfit);
            setValue('payment_percent_1', Number(deposit));
            setValue('payment_percent_2', 100 - Number(deposit));
          }
        }
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/prices`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setMasterPrices(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/customers`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setCustomers(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/coverrules`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setCoverRules(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/product-categories`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setProductCategories(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/formulas`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setFormulas(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/templates`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) setTemplates(data);
      })
      .catch(console.error);

    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/order-statuses`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(r => r.ok ? r.json() : [])
      .then(d => {
        if (Array.isArray(d)) setOrderStatuses(d);
      })
      .catch(() => { });

  }, [token]);

  const groupedConstants = constants.reduce((acc, curr) => {
    if (!acc[curr.type]) acc[curr.type] = [];
    acc[curr.type].push(curr);
    return acc;
  }, {} as Record<string, any[]>);

  const ctpPriceLarge = Number(constants.find(c => c.type === 'CTP_PLATE_PRICE')?.value || '8800') || 8800;
  const ctpPriceSmall = Number(constants.find(c => c.type === 'CTP_PLATE_PRICE_SMALL')?.value || '6800') || 6800;
  const ctpPrice = ctpPriceLarge;

  const categoryOptions = React.useMemo(() => {
    // Standard groups in prioritized order
    const GROUP_ORDER = [
      '⭐ Түгээмэл хэвлэл',
      '📚 Ном, сэтгүүл',
      '📢 Маркетинг, сурталчилгаа',
      '📦 Сав баглаа боодол',
      '🏢 Албан хэрэгцээ, маягт',
      '⚙️ Бусад / Тусгай хэвлэл'
    ];

    const DEFAULT_GROUPS: Record<string, string> = {
      'Ном өнгөт': '⭐ Түгээмэл хэвлэл',
      'Ном хар': '⭐ Түгээмэл хэвлэл',
      'Түргэн хэвлэл': '⭐ Түгээмэл хэвлэл',
      'Нэрийн хуудас': '⭐ Түгээмэл хэвлэл',
      'Тор': '⭐ Түгээмэл хэвлэл',
      'Брошур': '⭐ Түгээмэл хэвлэл',
      'Календар': '⭐ Түгээмэл хэвлэл',
      'Хортой маягт': '⭐ Түгээмэл хэвлэл',
      'Сэтгүүл': '📚 Ном, сэтгүүл',
      'Дэвтэр': '📚 Ном, сэтгүүл',
      'Танилцуулга': '📚 Ном, сэтгүүл',
      'Сонин': '📚 Ном, сэтгүүл',
      'Зурагт хуудас': '📢 Маркетинг, сурталчилгаа',
      'Постер': '📢 Маркетинг, сурталчилгаа',
      'Урилга': '📢 Маркетинг, сурталчилгаа',
      'Меню': '📢 Маркетинг, сурталчилгаа',
      'Хайрцаг': '📦 Сав баглаа боодол',
      'Шошго': '📦 Сав баглаа боодол',
      'Стикер': '📦 Сав баглаа боодол',
      'Албан бланк': '🏢 Албан хэрэгцээ, маягт',
      'Хавтас': '🏢 Албан хэрэгцээ, маягт',
      'Дугтуй': '🏢 Албан хэрэгцээ, маягт',
      'Сертификат': '🏢 Албан хэрэгцээ, маягт',
      'Билет': '🏢 Албан хэрэгцээ, маягт',
      'Маягт': '🏢 Албан хэрэгцээ, маягт',
      'Даралт': '⚙️ Бусад / Тусгай хэвлэл',
      'Промо': '⚙️ Бусад / Тусгай хэвлэл',
      'Дахин хэвлэлт': '⚙️ Бусад / Тусгай хэвлэл',
      'Бусад': '⚙️ Бусад / Тусгай хэвлэл',
    };

    const itemMap = new Map<string, { value: string; label: string; group: string; sort_order: number }>();

    // 1. Dynamic product_category from DB (managed in /admin/product-categories)
    if (Array.isArray(productCategories) && productCategories.length > 0) {
      productCategories.forEach((cat: any) => {
        if (cat?.name) {
          const group = cat.group_name || DEFAULT_GROUPS[cat.name] || '⚙️ Бусад / Тусгай хэвлэл';
          const sortOrder = Number(cat.sort_order) || 99;
          itemMap.set(cat.name, { value: cat.name, label: cat.name, group, sort_order: sortOrder });
        }
      });
    }

    // 2. Complete list of all 29 standard printing product categories with canonical sort orders
    const standardCategories = [
      { name: 'Ном өнгөт', order: 1 },
      { name: 'Ном хар', order: 2 },
      { name: 'Түргэн хэвлэл', order: 3 },
      { name: 'Нэрийн хуудас', order: 4 },
      { name: 'Тор', order: 5 },
      { name: 'Брошур', order: 6 },
      { name: 'Календар', order: 7 },
      { name: 'Хортой маягт', order: 8 },
      { name: 'Сэтгүүл', order: 9 },
      { name: 'Дэвтэр', order: 10 },
      { name: 'Танилцуулга', order: 11 },
      { name: 'Сонин', order: 12 },
      { name: 'Зурагт хуудас', order: 13 },
      { name: 'Постер', order: 14 },
      { name: 'Урилга', order: 15 },
      { name: 'Меню', order: 16 },
      { name: 'Хайрцаг', order: 17 },
      { name: 'Шошго', order: 18 },
      { name: 'Стикер', order: 19 },
      { name: 'Албан бланк', order: 20 },
      { name: 'Хавтас', order: 21 },
      { name: 'Дугтуй', order: 22 },
      { name: 'Сертификат', order: 23 },
      { name: 'Билет', order: 24 },
      { name: 'Маягт', order: 25 },
      { name: 'Даралт', order: 26 },
      { name: 'Промо', order: 27 },
      { name: 'Дахин хэвлэлт', order: 28 },
      { name: 'Бусад', order: 29 },
    ];

    standardCategories.forEach(sc => {
      if (!itemMap.has(sc.name)) {
        itemMap.set(sc.name, {
          value: sc.name,
          label: sc.name,
          group: DEFAULT_GROUPS[sc.name] || '⚙️ Бусад / Тусгай хэвлэл',
          sort_order: sc.order
        });
      }
    });

    // 3. Constants table (type: 'CATEGORY')
    if (groupedConstants['CATEGORY']) {
      const OBSOLETE_CATEGORIES = new Set(['Календарь', 'Бланк', 'Түргэн хэвлэл Konica']);
      groupedConstants['CATEGORY'].forEach((c: any) => {
        if (c?.value && !OBSOLETE_CATEGORIES.has(c.value) && !itemMap.has(c.value)) {
          itemMap.set(c.value, {
            value: c.value,
            label: c.value,
            group: DEFAULT_GROUPS[c.value] || '⚙️ Бусад / Тусгай хэвлэл',
            sort_order: 99
          });
        }
      });
    }

    // Group items into React-Select grouped options format
    const groupBuckets: Record<string, { value: string; label: string; sort_order: number }[]> = {};
    GROUP_ORDER.forEach(g => { groupBuckets[g] = []; });

    itemMap.forEach(item => {
      const g = item.group;
      if (!groupBuckets[g]) {
        groupBuckets[g] = [];
      }
      groupBuckets[g].push({ value: item.value, label: item.label, sort_order: item.sort_order });
    });

    const result: { label: string; options: { value: string; label: string }[] }[] = [];
    GROUP_ORDER.forEach(g => {
      if (groupBuckets[g] && groupBuckets[g].length > 0) {
        groupBuckets[g].sort((a, b) => a.sort_order - b.sort_order);
        result.push({
          label: g,
          options: groupBuckets[g].map(it => ({ value: it.value, label: it.label }))
        });
      }
    });

    Object.keys(groupBuckets).forEach(g => {
      if (!GROUP_ORDER.includes(g) && groupBuckets[g].length > 0) {
        groupBuckets[g].sort((a, b) => a.sort_order - b.sort_order);
        result.push({
          label: g,
          options: groupBuckets[g].map(it => ({ value: it.value, label: it.label }))
        });
      }
    });

    return result;
  }, [productCategories, groupedConstants]);

  // Format deadline for date input
  const defaultDeadline = initialData?.deadline ? new Date(initialData.deadline).toISOString().split('T')[0] : '';

  const { register, control, watch, handleSubmit, setValue, getValues } = useForm<OrderFormValues>({
    defaultValues: initialData ? { ...initialData, deadline: defaultDeadline } : {
      customer_name: '', phone: '', company_name: '', company_registry: '', order_type: 'STANDARD', lead_source: 'Шууд харилцагч', deadline: '', product_name: '', category: '', total_qty: 0,
      size: '', sub_size: '', custom_width: 0, custom_height: 0, needs_design: false, design_status: 'Эх бэлэн', design_cost: 0, is_urgent: false, sales_person_name: user?.full_name || user?.name || '', notes: '',
      cover_color: '', inner_color: '', has_bookmark: '', total_pages: 0, print_cost: 0,
      materials: [],
      operations: [],
      outsourced: [],
      profit_margin: 2.3, payment_method_1: '', payment_percent_1: 50, payment_method_2: '', payment_percent_2: 50,
      has_vat: false, manual_unit_price: initialData?.manual_unit_price || null, finance_notes: '', status: 'Санхүү хүлээгдэж буй', next_process: ''
    }
  });

  const { fields: materialFields, append: appendMaterial, remove: removeMaterial, replace: replaceMaterials } = useFieldArray({ control, name: 'materials' });
  const { fields: opFields, append: appendOp, remove: removeOp, update: updateOp, replace: replaceOps } = useFieldArray({ control, name: 'operations' });
  const [opModalTab, setOpModalTab] = useState<'ALL' | 'BILLABLE' | 'NON_BILLABLE'>('ALL');
  const [opModalStage, setOpModalStage] = useState<string>('All');
  const [opModalSearch, setOpModalSearch] = useState<string>('');
  const { fields: outFields, append: appendOut, remove: removeOut } = useFieldArray({ control, name: 'outsourced' });

  const updateBagDimensions = (nextDims: BagDimensions) => {
    setBagDims(nextDims);
    const fw = (nextDims.width + nextDims.gusset) * 2;
    const fh = nextDims.height + nextDims.topFold + nextDims.bottomFold;
    const sizeStr = `Тор ${nextDims.width}х${nextDims.height}х${nextDims.gusset} (Дэлгээс: ${fw}х${fh}см)`;
    const subSizeStr = `${nextDims.width}х${nextDims.height}х${nextDims.gusset}см (Амсар: ${nextDims.topFold}см, Ёроол: ${nextDims.bottomFold}см)`;
    setValue('size', sizeStr);
    setValue('sub_size', subSizeStr);
  };

  useEffect(() => {
    if (initialData) {
      if (initialData.category === 'Тор' || initialData.category === 'Цаасан тор' || initialData.size?.startsWith('Тор')) {
        const parsed = parseBagDimensions(initialData.size, initialData.sub_size);
        setBagDims(parsed);
      }
      if (initialData.payment_method_1 === 'Бартер' || initialData.payment_method_2 === 'Бартер') {
        setValue('order_type', 'BARTER');
      } else if (initialData.payment_method_1 === 'Хандив' || initialData.payment_method_2 === 'Хандив') {
        setValue('order_type', 'DONATION');
      }
    }
  }, [initialData]);

  const [isSavingPreset, setIsSavingPreset] = useState(false);

  const allBagPresets = useMemo(() => {
    const list = [...STANDARD_BAG_PRESETS];
    if (groupedConstants['BAG_SIZE']) {
      groupedConstants['BAG_SIZE'].forEach((c: any) => {
        const parsed = parseBagDimensions(c.value, c.description);
        const fw = (parsed.width + parsed.gusset) * 2;
        const fh = parsed.height + parsed.topFold + parsed.bottomFold;
        const label = `🛍️ ${c.value}`;
        if (!list.some(p => p.label === label || (p.width === parsed.width && p.height === parsed.height && p.gusset === parsed.gusset))) {
          list.unshift({
            label,
            width: parsed.width,
            height: parsed.height,
            gusset: parsed.gusset,
            topFold: parsed.topFold,
            bottomFold: parsed.bottomFold,
            desc: c.description || `Дэлгээс: ${fw}х${fh} см`
          });
        }
      });
    }
    return list;
  }, [groupedConstants]);

  const handleSelectBagPreset = (presetLabel: string) => {
    setSelectedBagPreset(presetLabel);
    const found = allBagPresets.find(p => p.label === presetLabel);
    if (found && presetLabel !== '✏️ Тусгай / Гараар оруулах') {
      updateBagDimensions({
        width: found.width,
        height: found.height,
        gusset: found.gusset,
        topFold: found.topFold,
        bottomFold: found.bottomFold
      });
    }
  };

  const handleSaveBagPreset = async () => {
    const defaultName = `Тор ${bagDims.width}х${bagDims.height}х${bagDims.gusset}`;
    const presetName = prompt(
      'Хадгалах бэлдэцийн нэрийг оруулна уу (Жишээ: Тор 24х32х8 (А4)):',
      defaultName
    );
    if (!presetName || !presetName.trim()) return;

    try {
      setIsSavingPreset(true);
      const fw = (bagDims.width + bagDims.gusset) * 2;
      const fh = bagDims.height + bagDims.topFold + bagDims.bottomFold;
      const payload = {
        type: 'BAG_SIZE',
        value: presetName.trim(),
        description: `Дэлгээс: ${fw}х${fh}см, Амсар: ${bagDims.topFold}см, Ёроол: ${bagDims.bottomFold}см`
      };

      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/constants`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const newConst = await res.json();
        setConstants(prev => [...prev, newConst]);
        setSelectedBagPreset(`🛍️ ${newConst.value}`);
        alert('Торны хэмжээ амжилттай хадгалагдлаа!');
      } else {
        alert('Хадгалахад алдаа гарлаа.');
      }
    } catch (e) {
      console.error('Failed to save bag preset', e);
      alert('Хадгалахад алдаа гарлаа.');
    } finally {
      setIsSavingPreset(false);
    }
  };

  const getA7Size = () => {
    const s = getValues('size');
    return s === 'Custom' ? `${getValues('custom_width') || 0}x${getValues('custom_height') || 0}` : (s || 'A5');
  };

  const evaluateDynamicFormula = (index: number, mOverrides: any = {}, globalOverrides: any = {}) => {
    const currentM = getValues(`materials.${index}`) || {};
    const m = { ...currentM, ...mOverrides };
    if (!m.formula_id) return false;
    const f = formulas.find(x => x.id === Number(m.formula_id));
    if (!f) return false;
    try {
      const a7 = globalOverrides.size !== undefined ? globalOverrides.size : getA7Size();
      const b4 = globalOverrides.total_pages !== undefined ? globalOverrides.total_pages : (getValues('total_pages') || 0);
      const divs = calculatePaperDivision(m.print_size || 'A2', a7);
      const press = Number(m.press_sheet) || 1;
      const setups = calculateSetups(press, divs);
      const scope = {
        base_qty: Number(m.base_qty) || 0,
        extra_qty: Number(m.extra_qty) || 0,
        divide_by: Number(m.divide_by) || 1,
        press_sheet: press,
        total_pages: Number(b4) || 0,
        setups: setups
      };
      const total = evaluate(f.expression, scope);
      setValue(`materials.${index}.total_qty`, total);
      const divBy = Number(m.divide_by) || 1;
      setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy));
      return true;
    } catch (e) {
      console.error("Formula eval error", e);
      return false;
    }
  };
  const formValues = watch();

  const [prevCategory, setPrevCategory] = useState(initialData?.category || '');
  const isApplyingTemplateRef = React.useRef(false);

  const evaluateOperationFormula = (expression: string, overrideMaterials?: any[], overrideValues?: any) => {
    try {
      const cat = overrideValues?.category || getValues('category');
      const categoryConfig = productCategories.find((c: any) => c.name === cat) || {};
      const getColorsCount = (colorStr: string) => {
        if (!colorStr) return 0;
        const match = colorStr.match(/(\d+)\s*\+\s*(\d+)/);
        if (match) return Number(match[1]) + Number(match[2]);
        const single = colorStr.match(/(\d+)/);
        if (single) return Number(single[1]);
        return 1;
      };

      const materials = overrideMaterials || getValues('materials') || [];
      const innerMats = materials.filter((m: any) => {
        if (isCoverMaterial(m)) return false;
        const aux = getMaterialType(m.material_name, m.notes);
        return !aux.isNonPrinted && aux.type !== 'coating' && aux.type !== 'strap';
      });
      const coverMats = materials.filter((m: any) => isCoverMaterial(m));

      const inner_press_sheet = innerMats.reduce((acc: number, m: any) => acc + (Number(m.press_sheet) || 0), 0);
      const cover_press_sheet = coverMats.reduce((acc: number, m: any) => acc + (Number(m.press_sheet) || 0), 0);
      const press_sheet = inner_press_sheet + cover_press_sheet;

      const inner_base_sheets = innerMats.reduce((acc: number, m: any) => acc + ((Number(m.base_qty) || 0) * (Number(m.press_sheet) || 0)), 0);
      const cover_base_sheets = coverMats.reduce((acc: number, m: any) => acc + ((Number(m.base_qty) || 0) * (Number(m.press_sheet) || 0)), 0);
      const total_base_sheets = inner_base_sheets + cover_base_sheets;

      const inner_printed_sheets = innerMats.reduce((acc: number, m: any) => acc + (Number(m.total_qty) || 0), 0);
      const cover_printed_sheets = coverMats.reduce((acc: number, m: any) => acc + (Number(m.total_qty) || 0), 0);
      const total_printed_sheets = inner_printed_sheets + cover_printed_sheets;

      const cover_sheets = coverMats.reduce((acc: number, m: any) => acc + (Number(m.base_qty) || 0) + (Number(m.extra_qty) || 0), 0);

      const scope = {
        total_qty: Number(overrideValues?.total_qty || getValues('total_qty')) || 0,
        total_pages: Number(overrideValues?.total_pages || getValues('total_pages')) || 0,
        waste_qty: Number(categoryConfig.waste_qty) || 0,
        cover_colors: getColorsCount(overrideValues?.cover_color || getValues('cover_color') || ''),
        inner_colors: getColorsCount(overrideValues?.inner_color || getValues('inner_color') || ''),
        press_sheet,
        cover_sheets,
        inner_base_sheets,
        cover_base_sheets,
        total_base_sheets,
        inner_printed_sheets,
        cover_printed_sheets,
        total_printed_sheets,
        inner_press_sheet,
        cover_press_sheet,
      };
      const res = evaluate(expression, scope);
      return Math.max(0, Math.ceil(res));
    } catch (e) {
      console.error('Operation formula error:', e);
      return 0;
    }
  };

  const syncStandardProductionOperations = (
    currentOps: any[],
    scopeOverrides?: {
      category?: string;
      binding_type?: string;
      total_qty?: number;
      total_pages?: number;
      cover_color?: string;
      inner_color?: string;
      materials?: any[];
      size?: string;
    }
  ) => {
    const cat = scopeOverrides?.category || getValues('category') || '';
    const bt = normalizeBinding(scopeOverrides?.binding_type !== undefined ? scopeOverrides.binding_type : getValues('binding_type'));
    const totalQty = Number(scopeOverrides?.total_qty !== undefined ? scopeOverrides.total_qty : getValues('total_qty')) || 0;
    const totalPages = Number(scopeOverrides?.total_pages !== undefined ? scopeOverrides.total_pages : getValues('total_pages')) || 0;
    const coverColor = scopeOverrides?.cover_color !== undefined ? scopeOverrides.cover_color : (getValues('cover_color') || '');
    const innerColor = scopeOverrides?.inner_color !== undefined ? scopeOverrides.inner_color : (getValues('inner_color') || '');
    const mats = scopeOverrides?.materials || getValues('materials') || [];
    const size = (scopeOverrides?.size || getValues('size') || 'A5').trim().toUpperCase();

    // 1. Purge obsolete operations
    const obsoleteList = [
      'Холио',
      'Цуглуулга (Холио)',
      'Хөөсөн хатуу хавтас хийх',
      'Хөөсөн хатуу хавтас',
      'Цаас амраах / Хэвэнд бэлтгэх',
      'Цаас амраах',
      'Өнгө тааруулах / Сигнатур тулгах',
      'Өнгө тааруулах',
      'Хатаалт хүлээх',
      'QR / Баркод уншиж шалгах',
      'QR унших',
      'Тусгай боодол / Хайрцаглах',
      'Тусгай боодол'
    ];

    let ops = (currentOps || []).filter((o: any) => {
      const name = (o.operation_name || '').trim();
      return !obsoleteList.includes(name);
    });

    const isNonOffset = ['Түргэн хэвлэл', 'Түргэн хэвлэл Konica', 'Даралт', 'Промо'].includes(cat);
    const catConfig = productCategories.find(c => c.name === cat);
    const isBookMode = catConfig?.calc_mode === 'BOOK_MODE' || cat === 'Ном хар' || cat === 'Ном өнгөт' || cat === 'Сэтгүүл' || cat === 'Танилцуулга' || cat === 'Дэвтэр' || cat === 'Сонин' || cat === 'Календар';

    // Calculate base sheets
    const innerMats = mats.filter((m: any) => {
      if (isCoverMaterial(m)) return false;
      const aux = getMaterialType(m.material_name, m.notes);
      return !aux.isNonPrinted && aux.type !== 'coating' && aux.type !== 'strap';
    });
    const coverMats = mats.filter((m: any) => isCoverMaterial(m));

    const inner_base_sheets = innerMats.reduce((acc: number, m: any) => acc + ((Number(m.base_qty) || 0) * (Number(m.press_sheet) || 0)), 0);
    const cover_base_sheets = coverMats.reduce((acc: number, m: any) => acc + ((Number(m.base_qty) || 0) * (Number(m.press_sheet) || 0)), 0);
    const total_base_sheets = inner_base_sheets + cover_base_sheets;
    const effectiveBaseSheets = total_base_sheets > 0 ? total_base_sheets : totalQty;

    // Helper to find or upsert operation
    const upsertOp = (
      name: string,
      targetQty: number,
      stage: string = 'POST_PRESS',
      notes: string = '',
      preferredUnitCost: number = 0
    ) => {
      const idx = ops.findIndex((o: any) => o.operation_name === name);
      const mp = masterPrices.find(p => p.item_name === name);
      const isPostProfit = mp?.is_post_profit ?? false;
      if (idx >= 0) {
        const cur = ops[idx];
        const cost = Number(cur.unit_cost) || 0;
        ops[idx] = {
          ...cur,
          qty: cur.is_manual ? cur.qty : targetQty,
          unit_cost: cost,
          is_pricing: cost > 0,
          is_post_profit: cur.is_post_profit !== undefined ? cur.is_post_profit : isPostProfit,
          production_stage: cur.production_stage || stage,
          notes: cur.notes || notes
        };
      } else {
        ops.push({
          operation_name: name,
          qty: targetQty,
          unit_cost: preferredUnitCost,
          is_pricing: preferredUnitCost > 0,
          is_post_profit: isPostProfit,
          production_stage: stage,
          is_manual: false,
          notes: notes
        });
      }
    };

    const removeOpIfNotManual = (namePattern: string) => {
      ops = ops.filter((o: any) => {
        if (o.is_manual) return true;
        return !o.operation_name?.includes(namePattern);
      });
    };

    // 2. Хэвлэх (Printing operations)
    if (!isNonOffset) {
      const getNumColors = (colorStr: string) => {
        if (!colorStr) return 4;
        const match = colorStr.match(/(\d+)/);
        return match ? Number(match[1]) : 4;
      };

      const existingPrintOps = ops.filter((o: any) => (o.operation_name || '').startsWith('Хэвлэх ('));
      const cCol = getNumColors(coverColor);
      const iCol = getNumColors(innerColor);
      const hasBothMats = coverMats.length > 0 && innerMats.length > 0;
      const isDiffColors = cCol !== iCol;

      if (existingPrintOps.length > 0) {
        if (existingPrintOps.length === 1 && hasBothMats && !isDiffColors) {
          // Гагцхүү 1 хэвлэх ажиллагаатай бөгөөд хавтас ба дотор ижил өнгөтэй үед (Сэтгүүл, Ном өнгөт, Танилцуулга)
          const po = existingPrintOps[0];
          if (!po.is_manual) {
            const combined = cover_base_sheets + inner_base_sheets;
            po.qty = combined > 0 ? combined : effectiveBaseSheets;
            if (!po.notes || po.notes === 'Үндсэн ажиллагаа' || po.notes === 'Хэвлэх') {
              po.notes = 'Хавтас ба дотор хэвлэлт';
            }
          }
        } else if (existingPrintOps.length === 1 && hasBothMats && isDiffColors) {
          // Хавтас ба дотор өөр өнгөтэй боловч зөвхөн 1 хэвлэх ажиллагаа байсан үед (жишээ нь Ном хар, Дэвтэр)
          const po = existingPrintOps[0];
          if (!po.is_manual) {
            po.operation_name = `Хэвлэх (${cCol} өнгө)`;
            po.qty = cover_base_sheets > 0 ? cover_base_sheets : totalQty;
            po.notes = 'Хавтас хэвлэх';
          }
          upsertOp(`Хэвлэх (${iCol} өнгө)`, inner_base_sheets > 0 ? inner_base_sheets : totalQty, 'PRINTING', 'Дотор хэвлэх');
        } else {
          existingPrintOps.forEach((po: any) => {
            if (!po.is_manual) {
              const notesLow = (po.notes || '').toLowerCase();
              const isCoverNote = notesLow.includes('хавтас');
              const isInnerNote = notesLow.includes('дотор');

              if (isCoverNote) {
                po.qty = cover_base_sheets > 0 ? cover_base_sheets : totalQty;
              } else if (isInnerNote) {
                po.qty = inner_base_sheets > 0 ? inner_base_sheets : totalQty;
              } else if (isDiffColors && po.operation_name.includes(`${cCol} өнгө`) && !po.operation_name.includes(`${iCol} өнгө`)) {
                po.qty = cover_base_sheets > 0 ? cover_base_sheets : totalQty;
              } else if (isDiffColors && po.operation_name.includes(`${iCol} өнгө`)) {
                po.qty = inner_base_sheets > 0 ? inner_base_sheets : totalQty;
              } else if (hasBothMats && !isDiffColors) {
                const combined = cover_base_sheets + inner_base_sheets;
                po.qty = combined > 0 ? combined : effectiveBaseSheets;
              } else if (coverMats.length > 0 && innerMats.length === 0) {
                po.qty = cover_base_sheets > 0 ? cover_base_sheets : effectiveBaseSheets;
              } else if (innerMats.length > 0 && coverMats.length === 0) {
                po.qty = inner_base_sheets > 0 ? inner_base_sheets : effectiveBaseSheets;
              } else {
                po.qty = effectiveBaseSheets;
              }
            }
          });
        }
      } else {
        if (coverMats.length > 0 && innerMats.length > 0 && isDiffColors) {
          upsertOp(`Хэвлэх (${cCol} өнгө)`, cover_base_sheets > 0 ? cover_base_sheets : totalQty, 'PRINTING', 'Хавтас хэвлэх');
          upsertOp(`Хэвлэх (${iCol} өнгө)`, inner_base_sheets > 0 ? inner_base_sheets : totalQty, 'PRINTING', 'Дотор хэвлэх');
        } else if (coverMats.length > 0 && innerMats.length > 0 && !isDiffColors) {
          const combined = cover_base_sheets + inner_base_sheets;
          upsertOp(`Хэвлэх (${cCol} өнгө)`, combined > 0 ? combined : effectiveBaseSheets, 'PRINTING', 'Хавтас ба дотор хэвлэлт');
        } else if (coverMats.length > 0) {
          upsertOp(`Хэвлэх (${cCol} өнгө)`, cover_base_sheets > 0 ? cover_base_sheets : totalQty, 'PRINTING', 'Хавтас хэвлэх');
        } else if (innerMats.length > 0) {
          upsertOp(`Хэвлэх (${iCol} өнгө)`, inner_base_sheets > 0 ? inner_base_sheets : totalQty, 'PRINTING', 'Дотор хэвлэх');
        } else {
          upsertOp(`Хэвлэх (4 өнгө)`, effectiveBaseSheets, 'PRINTING', 'Хэвлэх');
        }
      }
    } else {
      removeOpIfNotManual('Хэвлэх (');
    }

    // 3. Шалгах (Sheet inspection)
    if (!isNonOffset) {
      upsertOp('Шалгах', effectiveBaseSheets, 'POST_PRESS', 'Хуудас шалгах');
    } else {
      removeOpIfNotManual('Шалгах');
    }

    // 4. Цуглуулга (Collation)
    const needsCollation = isBookMode || totalPages > 4 || cat === 'Хортой маягт' || cat === 'Сонин';
    if (needsCollation) {
      upsertOp('Цуглуулга', effectiveBaseSheets, 'POST_PRESS', 'Цуглуулга');
    } else {
      removeOpIfNotManual('Цуглуулга');
    }

    // 5. Binding: Үдээ vs Наалт vs Хатуу хавтас vs Спираль
    if (bt === 'Үдээстэй') {
      removeOpIfNotManual('Наалт');
      removeOpIfNotManual('Спираль дарагч');
      upsertOp('Үдээ (Унаа үдээ)', totalQty, 'POST_PRESS', 'Төмөр үдээс');
    } else if (bt === 'Наалттай') {
      removeOpIfNotManual('Үдээ');
      removeOpIfNotManual('Спираль дарагч');
      upsertOp('Наалт', totalQty, 'POST_PRESS', 'Термо цавуун наалт');
    } else if (bt === 'Хатуу хавтастай' || bt === 'Хөндлөн хатуу хавтастай') {
      removeOpIfNotManual('Үдээ');
      removeOpIfNotManual('Спираль дарагч');
      upsertOp('Наалт', totalQty, 'POST_PRESS', 'Блок наалт');
      const hcOpName = getHardcoverAuxiliarySpecs(size).opName;
      upsertOp(hcOpName, totalQty, 'POST_PRESS', `${size} хатуу хавтас угсрах, наах`);
    } else if (bt === 'Супер хавтастай') {
      upsertOp('Супер хавтас хийх', totalQty, 'POST_PRESS', 'Супер хавтас нугалах, өмсгөх');
    } else if (bt === 'Блокон оёо') {
      const sewingQty = Math.ceil(totalPages / 16) * totalQty;
      upsertOp('Блокон оёо', sewingQty > 0 ? sewingQty : totalQty, 'POST_PRESS', 'Утас блокон оёо');
    } else if (bt === 'Спираль' || bt === 'Пүрштэй' || cat === 'Календар' || cat === 'Календарь' || bt === 'Хатуу суурьтай' || bt === 'Зөөлөн суурьтай' || bt === 'Зөөлөн хавтастай') {
      removeOpIfNotManual('Үдээ');
      removeOpIfNotManual('Наалт');
      upsertOp('Спираль дарагч', totalQty, 'POST_PRESS', 'Төмөр спиралиар үдэх');
      const isHardBase = (bt === 'Хатуу суурьтай' || bt === 'Хатуу хавтастай') || (mats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'cardboard') && bt !== 'Зөөлөн суурьтай' && bt !== 'Зөөлөн хавтастай');
      if (isHardBase) {
        const hcOpName = getHardcoverAuxiliarySpecs(size).opName;
        upsertOp(hcOpName, totalQty, 'POST_PRESS', `${size} хуанлийн картон суурь угсрах`);
      } else {
        removeOpIfNotManual('Хатуу хавтас');
        removeOpIfNotManual('Суурь хийх');
      }
    }

    // 6. Огтлоо (Trimming/Cutting)
    const isCalendar = cat === 'Календар' || cat === 'Календарь' || bt === 'Спираль' || bt === 'Пүрштэй';
    const hasCutting = ops.some((o: any) => (o.operation_name || '').startsWith('Огтлоо'));
    let defaultCuttingName = 'Огтлоо (Жижиг)';
    let defaultCuttingQty = 1;

    if (isCalendar) {
      defaultCuttingName = 'Огтлоо (Дунд)';
      defaultCuttingQty = 1;
    } else if (isBookMode || cat === 'Сэтгүүл' || cat === 'Ном хар' || cat === 'Ном өнгөт' || cat === 'Дэвтэр' || cat === 'Танилцуулга') {
      defaultCuttingName = 'Огтлоо (Гурван талт)';
      defaultCuttingQty = 2;
    } else if (cat === 'Зурагт хуудас' || cat === 'Сонин' || cat === 'Тор' || cat === 'Хавтас') {
      defaultCuttingName = 'Огтлоо (Том)';
      defaultCuttingQty = 1;
    }

    if (!hasCutting) {
      upsertOp(defaultCuttingName, defaultCuttingQty, 'POST_PRESS', 'Огтлох');
    } else {
      if (isCalendar) {
        const cIdx = ops.findIndex((o: any) => (o.operation_name || '').startsWith('Огтлоо'));
        if (cIdx >= 0 && !ops[cIdx].is_manual && ops[cIdx].operation_name === 'Огтлоо (Гурван талт)') {
          ops[cIdx].operation_name = 'Огтлоо (Дунд)';
          ops[cIdx].qty = 1;
        }
      } else if (isBookMode) {
        const cIdx = ops.findIndex((o: any) => (o.operation_name || '').startsWith('Огтлоо'));
        if (cIdx >= 0 && !ops[cIdx].is_manual && ops[cIdx].operation_name !== 'Огтлоо (Гурван талт)') {
          ops[cIdx].operation_name = 'Огтлоо (Гурван талт)';
          ops[cIdx].qty = 2;
        }
      }
    }

    // 7. Чанарын эцсийн хяналт (Universal Final QC)
    upsertOp('Чанарын эцсийн хяналт', totalQty, 'PACKAGING', 'Эцсийн согог шалгалт');

    // Stage order: PRE_PRESS, PRINTING, POST_PRESS, PACKAGING
    const stageOrder: Record<string, number> = {
      PRE_PRESS: 1,
      PRINTING: 2,
      POST_PRESS: 3,
      PACKAGING: 4
    };

    ops.sort((a: any, b: any) => {
      const sa = stageOrder[a.production_stage || 'POST_PRESS'] || 3;
      const sb = stageOrder[b.production_stage || 'POST_PRESS'] || 3;
      return sa - sb;
    });

    return ops;
  };

  const applyFullTemplate = (t: any) => {
    if (!t) return;
    isApplyingTemplateRef.current = true;

    // 1. Basic fields
    if (t.category) {
      setPrevCategory(t.category);
      setValue('category', t.category);
    }
    setValue('product_name', t.template_name || t.product_name || 'Загварын бүтээгдэхүүн');
    if (t.size) setValue('size', t.size);
    if (t.binding_type) setValue('binding_type', t.binding_type);
    if (t.cover_color) setValue('cover_color', t.cover_color);
    if (t.inner_color) setValue('inner_color', t.inner_color);
    if (t.total_pages) setValue('total_pages', t.total_pages);
    if (t.needs_design !== undefined) setValue('needs_design', t.needs_design);
    if (t.design_status) setValue('design_status', t.design_status);
    if (t.design_cost !== undefined) setValue('design_cost', t.design_cost);
    if (t.notes) setValue('notes', t.notes);

    if (t.category === 'Түргэн хэвлэл' || t.category === 'Түргэн хэвлэл Konica') {
      const tName = (t.template_name || '').toLowerCase();
      if (tName.includes('бланк') || t.category === 'Албан бланк') {
        setKonicaSubtype('OFFICIAL_BLANK');
      } else if (tName.includes('нэрийн') || t.size === '90x50') {
        setKonicaSubtype('BUSINESS_CARD');
      } else if (tName.includes('хар ном') || tName.includes('шар')) {
        setKonicaSubtype('BLACK_BOOK');
      } else if (tName.includes('хуудастай') || (Number(t.total_pages) > 1)) {
        setKonicaSubtype('PRINT_MULTI_PAGE');
      } else {
        setKonicaSubtype('PRINT_SHEET');
      }
    }

    // 2. Order data specifics
    if (t.order_data) {
      const od = typeof t.order_data === 'string' ? JSON.parse(t.order_data) : t.order_data;
      if (od.sub_size) setValue('sub_size', od.sub_size);

      // Total qty
      const nameQtyMatch = (t.template_name || '').match(/(\d+)\s*ш/i);
      const parsedNameQty = nameQtyMatch ? Number(nameQtyMatch[1]) : 0;
      const tQty = t.total_qty || od.total_qty || (parsedNameQty > 0 ? parsedNameQty : (od.materials && od.materials[0]?.base_qty)) || 1000;
      setValue('total_qty', tQty);

      // Specifications
      if (od.specifications) {
        if (od.specifications.cover_color) setValue('cover_color', od.specifications.cover_color);
        if (od.specifications.inner_color) setValue('inner_color', od.specifications.inner_color);
        if (od.specifications.total_pages) setValue('total_pages', od.specifications.total_pages);
        if (od.specifications.has_bookmark !== undefined) setValue('has_bookmark', String(od.specifications.has_bookmark));
        if (od.specifications.has_printed_endpaper !== undefined) setValue('has_printed_endpaper', od.specifications.has_printed_endpaper);
        if (od.specifications.has_super_cover !== undefined) setValue('has_super_cover', od.specifications.has_super_cover);
        if (od.specifications.print_cost !== undefined) setValue('print_cost', od.specifications.print_cost);
      }

      // If category or product is Тор (Bag), configure bag dimensions
      if (t.category === 'Тор' || t.category === 'Цаасан тор' || t.template_name?.includes('Тор') || t.size?.startsWith('Тор')) {
        const parsed = parseBagDimensions(t.size, od.sub_size);
        updateBagDimensions(parsed);
      }

      // Materials with live prices from masterPrices and strict offset calculation rules
      let smartMaterials: any[] = [];
      if (od.materials && Array.isArray(od.materials)) {
        const a7 = (t.size || getValues('size') || 'A5').trim().toUpperCase();
        const category = (t.category || getValues('category') || '').trim();
        const bt = (t.binding_type || getValues('binding_type') || '').trim();
        const b4 = Number(t.total_pages || od.specifications?.total_pages || getValues('total_pages')) || 0;

        smartMaterials = od.materials.map((m: any) => {
          const mp = masterPrices.find(p => p.item_name === m.material_name);
          const aux = getMaterialType(m.material_name, m.notes);
          const pMat = parseMaterial(m.material_name);

          let rowPrintSize = m.print_size;
          let rowDivideBy = Number(m.divide_by) || 1;
          let rowPressSheet = String(m.press_sheet || '');
          let rowSize = m.size;
          let rowNotes = m.notes || '';
          let baseQty = Number(m.base_qty) || tQty;
          let extraQty = Number(m.extra_qty) || 0;
          let totalQty = Number(m.total_qty) || baseQty;
          let sheetQty = Number(m.sheet_qty) || Math.ceil(totalQty / rowDivideBy);

          let rowMatName = m.material_name;
          if (aux.type === 'ctp') {
            const normSize = normalizeCtpSize(m.size);
            rowSize = normSize;
            rowMatName = `CTP хавтан (${normSize})`;
            rowPrintSize = m.print_size || 'A2';
            rowPressSheet = String(m.press_sheet || '');
            rowDivideBy = 1;
            let plateCount = Number(m.sheet_qty || m.base_qty) || 0;
            if (plateCount >= 100 && plateCount === tQty) {
              plateCount = 4;
            }
            baseQty = plateCount;
            extraQty = 0;
            totalQty = plateCount;
            sheetQty = plateCount;
          } else if (aux.isNonPrinted) {
            rowPrintSize = '';
            if (aux.type === 'cardboard') {
              const specs = getHardcoverAuxiliarySpecs(a7);
              const isCalendar = category === 'Календар' || category === 'Календарь' || formValues.binding_type === 'Спираль' || t.binding_type === 'Спираль';
              const cDiv = isCalendar ? (specs.standCardboardDiv || 8) : specs.cardboardDiv;
              rowDivideBy = cDiv;
              rowPressSheet = '1';
              const cardboardPieces = isCalendar ? tQty : tQty * 2;
              baseQty = cardboardPieces;
              extraQty = 0;
              totalQty = cardboardPieces;
              sheetQty = Math.ceil(cardboardPieces / cDiv);
              rowNotes = isCalendar ? `Суурийн картон (${cDiv}ш гарна)` : `Хатуу хавтасны картон (${cDiv}ш гарна)`;
            } else if (aux.type === 'spiral_wire') {
              const loops = getSpiralLoops(a7);
              const totalLoops = tQty * loops;
              rowDivideBy = 1;
              rowPressSheet = '—';
              baseQty = totalLoops;
              extraQty = 0;
              totalQty = totalLoops;
              sheetQty = totalLoops;
              rowNotes = `Спираль нуруу (${loops} нүх)`;
            } else if (aux.type === 'stand_lining') {
              const specs = getHardcoverAuxiliarySpecs(a7);
              const lDiv = specs.standLiningDiv || 7;
              rowDivideBy = lDiv;
              rowPressSheet = '—';
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty;
              sheetQty = Math.ceil(tQty / lDiv);
              rowNotes = `Суурийн дотор цаас (Под)`;
            } else if (aux.type === 'endpaper_super') {
              const superSpecs = getSuperCoverSpecs(a7);
              rowDivideBy = superSpecs.endpaperDiv;
              rowPressSheet = '1';
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty;
              sheetQty = Math.ceil(tQty / superSpecs.endpaperDiv);
            } else if (aux.type === 'endpaper_plain') {
              const specs = getHardcoverAuxiliarySpecs(a7);
              rowDivideBy = specs.endpaperDiv;
              rowPressSheet = '1';
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty;
              sheetQty = Math.ceil(tQty / specs.endpaperDiv);
            } else if (aux.type === 'capital') {
              const specs = getHardcoverAuxiliarySpecs(a7);
              rowPressSheet = '';
              rowDivideBy = specs.headbandDiv;
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty;
              sheetQty = Math.ceil(tQty / specs.headbandDiv);
            } else if (aux.type === 'ribbon') {
              const specs = getHardcoverAuxiliarySpecs(a7);
              rowPressSheet = '';
              rowDivideBy = 1;
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty;
              sheetQty = Math.ceil(tQty * specs.ribbonLength);
            } else if (aux.type === 'strap') {
              rowPressSheet = '';
              rowDivideBy = 1;
              baseQty = tQty;
              extraQty = 0;
              totalQty = tQty * 2;
              sheetQty = tQty * 2;
            }
          } else if (aux.type === 'super_cover') {
            const superSpecs = getSuperCoverSpecs(a7);
            rowPrintSize = superSpecs.coverPrintSize;
            rowPressSheet = '1';
            rowDivideBy = superSpecs.coverDiv;
            baseQty = tQty;
            extraQty = 100;
            totalQty = tQty + 100;
            sheetQty = Math.ceil((tQty + 100) / superSpecs.coverDiv);
          } else if (aux.type === 'endpaper_printed') {
            const specs = getHardcoverAuxiliarySpecs(a7);
            rowPrintSize = specs.endpaperPrinted.printSize;
            rowPressSheet = specs.endpaperPrinted.pressSheet;
            rowDivideBy = specs.endpaperPrinted.divBy;
            baseQty = tQty;
            extraQty = specs.endpaperPrinted.extra;
            totalQty = (tQty * specs.endpaperPrinted.baseMultiplier) + specs.endpaperPrinted.extra;
            sheetQty = Math.ceil(totalQty / specs.endpaperPrinted.divBy);
          } else if (aux.type === 'coating') {
            rowPressSheet = '';
            rowDivideBy = 1;
            baseQty = tQty;
            const tOps = (od.operations || []).map((o: any) => ({ operation_name: o.operation_name || o.name }));
            extraQty = calculateCoatingMakeready(baseQty, tOps, m.notes);
            const mult = (rowPrintSize === 'B2' || a7.includes('B2')) ? 0.007 : ((rowPrintSize === 'A2' || a7.includes('A2')) ? 0.006 : 0.004);
            totalQty = baseQty + extraQty;
            sheetQty = Number((totalQty * mult).toFixed(2));
          } else {
            // Standard printed materials (Cover, Inner, Single-sheet)
            if (!rowSize || ['A5', 'A4', 'B5', 'A2', 'B4', 'Custom'].includes(rowSize)) {
              rowSize = pMat.sizeName || 'A0';
            }

            const isCover = isCoverMaterial(m);
            const effectiveBt = bt || (isCover ? 'Наалттай' : '');
            const coverLogic = isCover ? getCoverLogic(a7, effectiveBt, coverRules) : null;

            if (coverLogic) {
              rowPressSheet = String(coverLogic.pressSheet);
              rowDivideBy = coverLogic.divideBy;
              if (coverLogic.printSize) rowPrintSize = coverLogic.printSize;
              baseQty = tQty;
              extraQty = calculateMakeready(baseQty, { category, isCover: true, color: t.cover_color || getValues('cover_color') });
              const divs = calculatePaperDivision(rowPrintSize || 'A2', a7) || 1;
              const setups = calculateSetups(Number(rowPressSheet) || 1, divs);
              totalQty = (baseQty * (Number(rowPressSheet) || 1)) + (extraQty * setups);
              sheetQty = Math.ceil(totalQty / rowDivideBy);
            } else if (isCover) {
              rowPressSheet = String(m.press_sheet || '1');
              if (!rowPrintSize) rowPrintSize = getDefaultPrintSize(category, a7, true, bt, coverRules);
              const matDivs = calculatePaperDivision(rowSize, rowPrintSize);
              if (matDivs > 0) rowDivideBy = matDivs;
              baseQty = tQty;
              extraQty = calculateMakeready(baseQty, { category, isCover: true, color: t.cover_color || getValues('cover_color') });
              const divs = calculatePaperDivision(rowPrintSize || 'A2', a7) || 1;
              const setups = calculateSetups(Number(rowPressSheet) || 1, divs);
              totalQty = (baseQty * (Number(rowPressSheet) || 1)) + (extraQty * setups);
              sheetQty = Math.ceil(totalQty / rowDivideBy);
            } else if (isInnerPageMaterial(m, category)) {
              // ЗӨВХӨН ДОТОР ХУУДСАН ДЭЭР ХЭВЛЭЛИЙН ХУУДАС БОДОГДОНО!
              if (!rowPrintSize) rowPrintSize = getDefaultPrintSize(category, a7, false, bt, coverRules);
              const matDivs = calculatePaperDivision(rowSize, rowPrintSize);
              if (matDivs > 0) rowDivideBy = matDivs;
              const m4 = calculateInnerPressSheet(b4, rowPrintSize, a7);
              rowPressSheet = String(m4);
              baseQty = tQty;
              extraQty = calculateMakeready(baseQty, { category, isCover: false, color: t.inner_color || getValues('inner_color') });
              const divs = calculatePaperDivision(rowPrintSize || 'A2', a7) || 1;
              const setups = calculateSetups(m4, divs);
              totalQty = (baseQty * m4) + (extraQty * setups);
              sheetQty = Math.ceil(totalQty / rowDivideBy);
            } else {
              // 1-хуудаст бүтээгдэхүүн (Брошур, Тор, Флаер гэх мэт)
              if (!rowPrintSize) rowPrintSize = getDefaultPrintSize(category, a7, false, bt, coverRules);
              const matDivs = calculatePaperDivision(rowSize, rowPrintSize);
              if (matDivs > 0) rowDivideBy = matDivs;
              rowPressSheet = '1';
              if (category === 'Брошур' || category === 'Флаер' || category === 'Хортой маягт') {
                const pDiv = calculatePaperDivision(rowPrintSize, a7) || 1;
                baseQty = Math.ceil(tQty / pDiv);
              } else {
                baseQty = tQty;
              }
              extraQty = calculateMakeready(baseQty, { category, isCover: false, color: t.cover_color || getValues('cover_color') });
              const setups = 1;
              totalQty = (baseQty * 1) + (extraQty * setups);
              sheetQty = Math.ceil(totalQty / rowDivideBy);
            }
          }

          return {
            ...m,
            material_name: rowMatName,
            size: rowSize,
            print_size: rowPrintSize,
            divide_by: rowDivideBy,
            press_sheet: rowPressSheet,
            base_qty: baseQty,
            extra_qty: extraQty,
            total_qty: totalQty,
            sheet_qty: sheetQty,
            notes: rowNotes,
            unit_cost: (mp && mp.unit_cost > 0) ? mp.unit_cost : (Number(m.unit_cost) || (aux.type === 'ctp' ? (normalizeCtpSize(rowSize) === '65x55' ? 6800 : 8800) : 0))
          };
        });
        setValue('materials', smartMaterials);
        replaceMaterials(smartMaterials);
      }

      // Operations with live prices and pre-evaluated formulas based on smartMaterials
      if (od.operations && Array.isArray(od.operations)) {
        const templateScope = {
          total_qty: tQty,
          total_pages: Number(t.total_pages || od.specifications?.total_pages) || 0,
          category: t.category,
          cover_color: t.cover_color || od.specifications?.cover_color,
          inner_color: t.inner_color || od.specifications?.inner_color
        };
        const smartOperations = od.operations
          .filter((o: any) => !(o.operation_name || '').startsWith('CTP хавтан'))
          .map((o: any) => {
            const mp = masterPrices.find(p => p.item_name === o.operation_name);
            const opName = o.operation_name || '';
            const stage = o.production_stage || mp?.production_stage || 'POST_PRESS';
            const cost = Number(o.unit_cost) || 0;
            const isPricing = cost > 0;

            let calcQty = Number(o.qty) || 0;
            if (mp && mp.formula && mp.formula.expression && !o.is_manual) {
              try {
                const res = evaluateOperationFormula(mp.formula.expression, smartMaterials, templateScope);
                if (res > 0) calcQty = res;
              } catch (err) {
                calcQty = Number(o.qty) || 0;
              }
            }

            return {
              ...o,
              qty: calcQty,
              is_pricing: isPricing,
              is_post_profit: o.is_post_profit !== undefined ? Boolean(o.is_post_profit) : Boolean(mp?.is_post_profit),
              production_stage: stage,
              is_manual: o.is_manual ?? false,
              unit_cost: cost
            };
          });
        const fullySyncedOps = syncStandardProductionOperations(smartOperations, {
          category: t.category,
          binding_type: t.binding_type,
          total_qty: tQty,
          total_pages: Number(t.total_pages || od.specifications?.total_pages) || 0,
          cover_color: t.cover_color || od.specifications?.cover_color,
          inner_color: t.inner_color || od.specifications?.inner_color,
          materials: smartMaterials,
          size: t.size
        });
        setValue('operations', fullySyncedOps);
        replaceOps(fullySyncedOps);
      }
      if (od.manual_unit_price !== undefined && od.manual_unit_price !== null) {
        setValue('manual_unit_price', Number(od.manual_unit_price));
      }
    }
  };

  useEffect(() => {
    if (!formValues.category) return;
    if (isApplyingTemplateRef.current) {
      setPrevCategory(formValues.category);
      isApplyingTemplateRef.current = false;
      return;
    }
    if (formValues.category !== prevCategory) {
      setPrevCategory(formValues.category);
      const catColors = getDefaultColorsForCategory(formValues.category);
      if (!getValues('cover_color') && catColors.coverColor) {
        setValue('cover_color', catColors.coverColor);
      }
      if (!getValues('inner_color') && catColors.innerColor) {
        setValue('inner_color', catColors.innerColor);
      }
      if (formValues.category === 'Тор' || formValues.category === 'Цаасан тор') {
        updateBagDimensions(bagDims);
      }
      // Find the category config
      const catConfig = productCategories.find(c => c.name === formValues.category);
      if (catConfig) {
        try {
          const defaults = catConfig.default_operations ? (Array.isArray(catConfig.default_operations)
            ? catConfig.default_operations
            : JSON.parse(catConfig.default_operations)) : [];

          const currentOps = getValues('operations') || [];
          // Хуучин Үндсэн ажиллагаануудыг устгах (зөвхөн гараар нэмсэн нь үлдэнэ)
          let newOps = currentOps.filter((o: any) => o.notes !== 'Үндсэн ажиллагаа');

          if (Array.isArray(defaults) && defaults.length > 0) {
            defaults.forEach((opName: string) => {
              const mp = masterPrices.find(m => m.category === 'Ажиллагаа' && m.item_name === opName);
              newOps.push({
                operation_name: opName,
                qty: 0, // will be auto-calculated later by evaluateOperationFormula
                unit_cost: 0,
                notes: 'Үндсэн ажиллагаа',
                is_manual: false,
                is_pricing: false,
                is_post_profit: Boolean(mp?.is_post_profit),
                production_stage: mp?.production_stage || 'POST_PRESS'
              });
            });
          }

          const syncedOps = syncStandardProductionOperations(newOps, {
            category: formValues.category,
            binding_type: formValues.binding_type,
            total_qty: formValues.total_qty,
            total_pages: formValues.total_pages,
            cover_color: formValues.cover_color,
            inner_color: formValues.inner_color,
            size: formValues.size
          });
          setValue('operations', syncedOps);
          replaceOps(syncedOps);
        } catch (e) {
          console.error("Failed to parse default operations", e);
        }

        try {
          const defMats = catConfig.default_materials ? (Array.isArray(catConfig.default_materials)
            ? catConfig.default_materials
            : JSON.parse(catConfig.default_materials)) : [];

          const currentMats = getValues('materials') || [];
          let newMats = currentMats.filter((m: any) =>
            m.notes !== 'Үндсэн материал' && m.notes !== 'Хавтас' && m.notes !== 'Дотор хуудас' && m.material_name && m.material_name.trim() !== ''
          );

          if (Array.isArray(defMats) && defMats.length > 0) {
            const a7 = getA7Size();
            let bt = getValues('binding_type') || '';
            const hasCover = Boolean(catConfig.has_cover);
            if (hasCover && (!bt || bt.trim() === '')) {
              if (formValues.category === 'Сэтгүүл' || formValues.category === 'Танилцуулга' || formValues.category === 'Дэвтэр') {
                bt = 'Үдээстэй';
              } else if (formValues.category === 'Календар') {
                bt = 'Спираль';
              } else {
                bt = 'Наалттай';
              }
              setValue('binding_type', bt);
            }
            let curPages = Number(getValues('total_pages')) || 0;
            if (curPages === 0 && (catConfig.has_pages || catConfig.calc_mode === 'BOOK_MODE')) {
              if (formValues.category === 'Сэтгүүл') curPages = 28;
              else if (formValues.category === 'Дэвтэр') curPages = 44;
              else if (formValues.category === 'Сонин') curPages = 8;
              else if (formValues.category === 'Танилцуулга') curPages = 4;
              else if (formValues.category === 'Календар') curPages = 26;
              else if (formValues.category === 'Ном өнгөт') curPages = 96;
              else if (formValues.category === 'Ном хар') curPages = 160;
              if (curPages > 0) {
                setValue('total_pages', curPages);
              }
            }
            const defPrintSize = getDefaultPrintSize(formValues.category, a7, false, bt, coverRules);
            const curQty = Number(getValues('total_qty')) || 0;

            defMats.forEach((matName: string, idx: number) => {
              const mp = masterPrices.find(m => m.item_name === matName || (m.category === 'Материал' && m.item_name === matName));
              const aux = getMaterialType(matName);
              const pMat = parseMaterial(matName);
              const matSize = pMat.sizeName || 'A0';
              let rowPrintSize = aux.isNonPrinted ? '' : defPrintSize;
              let rowDivideBy = 1;
              let isCoverRow = false;
              let rowBase = curQty;
              let rowExtra = calculateMakeready(rowBase, { category: formValues.category });
              let rowPress = '';
              let rowTotal = 0;
              let rowSheets = 0;

              const isInner = !isCoverRow && isInnerPageMaterial({ material_name: matName, notes: '', is_cover: false }, formValues.category);

              if (aux.isAux) {
                const specs = getHardcoverAuxiliarySpecs(a7);
                if (aux.type === 'coating') {
                  const coverRow = newMats.find((m: any) => m.is_cover) || newMats[0];
                  const chosenWidth = pMat.sizeName || (coverRow?.print_size ? getCoatingWidthFromPrintSize(coverRow.print_size) : '44 см');
                  rowDivideBy = coverRow ? (Number(coverRow.divide_by) || 1) : 1;
                  rowPress = coverRow ? String(coverRow.press_sheet || '1') : '1';
                  rowPrintSize = coverRow?.print_size || defPrintSize || 'A2';
                  rowBase = curQty;
                  rowExtra = calculateCoatingMakeready(rowBase, [], `${matName}`);
                  rowTotal = rowBase + rowExtra;
                  const coef = getCoatingCoefficient(chosenWidth);
                  rowSheets = Number((rowTotal * coef).toFixed(2));
                } else if (aux.type === 'cardboard') {
                  if (bt === 'Зөөлөн суурьтай' || bt === 'Зөөлөн хавтастай') {
                    return;
                  }
                  const isCalendar = formValues.category === 'Календар' || formValues.category === 'Календарь' || bt === 'Спираль' || bt === 'Хатуу суурьтай';
                  rowDivideBy = isCalendar ? (specs.standCardboardDiv || 8) : specs.cardboardDiv;
                  rowBase = isCalendar ? curQty : curQty * 2;
                  rowPress = '1';
                  rowTotal = rowBase;
                  rowExtra = 0;
                  rowSheets = Math.ceil(rowTotal / rowDivideBy);
                } else if (aux.type === 'spiral_wire') {
                  const loops = getSpiralLoops(a7);
                  rowBase = curQty * loops;
                  rowTotal = rowBase;
                  rowExtra = 0;
                  rowDivideBy = 1;
                  rowSheets = rowBase;
                  rowPress = '—';
                  rowPrintSize = '';
                } else if (aux.type === 'stand_lining') {
                  if (bt === 'Зөөлөн суурьтай' || bt === 'Зөөлөн хавтастай') {
                    return;
                  }
                  const lDiv = specs.standLiningDiv || 7;
                  rowDivideBy = lDiv;
                  rowBase = curQty;
                  rowTotal = curQty;
                  rowExtra = 0;
                  rowSheets = Math.ceil(curQty / lDiv);
                  rowPress = '—';
                  rowPrintSize = '';
                } else if (aux.type === 'endpaper_plain') {
                  rowDivideBy = specs.endpaperDiv;
                  rowPress = '1';
                  rowTotal = rowBase;
                  rowExtra = 0;
                  rowSheets = Math.ceil(rowTotal / rowDivideBy);
                } else if (aux.type === 'capital') {
                  rowDivideBy = specs.headbandDiv;
                  rowPress = '';
                  rowTotal = rowBase;
                  rowExtra = 0;
                  rowSheets = Math.ceil(rowTotal / rowDivideBy);
                } else if (aux.type === 'ribbon') {
                  rowDivideBy = 1;
                  rowPress = '';
                  rowBase = curQty;
                  rowTotal = curQty;
                  rowExtra = 0;
                  rowSheets = Math.ceil(curQty * specs.ribbonLength);
                } else if (aux.type === 'strap') {
                  rowDivideBy = 1;
                  rowPress = '';
                  rowBase = curQty;
                  rowTotal = curQty * 2;
                  rowExtra = 0;
                  rowSheets = curQty * 2;
                }
              } else if (hasCover && idx === 0) {
                isCoverRow = true;
                rowExtra = calculateMakeready(rowBase, { category: formValues.category, isCover: true, color: formValues.cover_color });
                const coverLogic = getCoverLogic(a7, bt, coverRules);
                if (coverLogic) {
                  rowPress = String(coverLogic.pressSheet);
                  rowDivideBy = coverLogic.divideBy;
                  rowPrintSize = coverLogic.printSize || getDefaultPrintSize(formValues.category, a7, true, bt, coverRules);
                } else {
                  rowPress = '1';
                  rowPrintSize = getDefaultPrintSize(formValues.category, a7, true, bt, coverRules);
                  rowDivideBy = calculatePaperDivision(matSize, rowPrintSize) || 4;
                }
                const coverDivs = calculatePaperDivision(rowPrintSize, a7) || 1;
                const coverSetups = calculateSetups(Number(rowPress) || 1, coverDivs);
                rowTotal = (rowBase * (Number(rowPress) || 1)) + (rowExtra * coverSetups);
                rowSheets = Math.ceil(rowTotal / rowDivideBy);
              } else if (curPages > 0 && isInner) {
                rowDivideBy = calculatePaperDivision(matSize, rowPrintSize) || 4;
                rowExtra = calculateMakeready(rowBase, { category: formValues.category, isCover: false, color: formValues.inner_color });
                const innerPress = calculateInnerPressSheet(curPages, rowPrintSize, a7);
                if (innerPress > 0) {
                  rowPress = String(innerPress);
                  const divs = calculatePaperDivision(rowPrintSize, a7);
                  const setups = calculateSetups(innerPress, divs);
                  rowTotal = (rowBase * innerPress) + (rowExtra * setups);
                  rowSheets = Math.ceil(rowTotal / rowDivideBy);
                }
              } else if (!hasCover && !catConfig.has_pages) {
                rowPress = '1';
                rowDivideBy = calculatePaperDivision(matSize, rowPrintSize) || 4;
                if (formValues.category === 'Брошур' || formValues.category === 'Флаер' || formValues.category === 'Хортой маягт' || formValues.category === 'Нэрийн хуудас') {
                  const pDiv = calculatePaperDivision(rowPrintSize, a7) || 1;
                  rowBase = Math.ceil(curQty / pDiv);
                  rowExtra = calculateMakeready(rowBase, { category: formValues.category, isCover: false, color: formValues.cover_color });
                  const pSetups = calculateSetups(1, pDiv);
                  rowTotal = (rowBase * 1) + (rowExtra * pSetups);
                } else {
                  rowExtra = calculateMakeready(rowBase, { category: formValues.category, isCover: false, color: formValues.cover_color });
                  rowTotal = rowBase + rowExtra;
                }
                rowSheets = Math.ceil(rowTotal / rowDivideBy);
              } else {
                rowDivideBy = calculatePaperDivision(matSize, rowPrintSize) || 4;
                rowPress = '';
                rowTotal = 0;
                rowSheets = 0;
              }

              const isCoating = aux.type === 'coating' || matName.includes('Бүрэлт');
              const chosenCoatingWidth = pMat.sizeName || (rowPrintSize ? getCoatingWidthFromPrintSize(rowPrintSize) : '44 см');
              const finalMatSize = isCoating ? chosenCoatingWidth : matSize;
              const isGloss = matName.includes('гялгар') || matName.includes('Гялгар');
              const finalNotes = isCoating
                ? `Хавтасны ${isGloss ? 'гялгар' : 'матт'} бүрэлт (${chosenCoatingWidth} хуулга, коэф: ${getCoatingCoefficient(chosenCoatingWidth)}, Х.хуудас: ${rowPress}, Хуваалт: ${rowDivideBy})`
                : (isCoverRow ? 'Хавтас' : (isInner ? 'Дотор хуудас' : 'Үндсэн материал'));

              newMats.push({
                material_name: matName,
                is_cover: isCoverRow,
                print_size: rowPrintSize,
                size: finalMatSize,
                press_sheet: rowPress,
                base_qty: rowBase,
                extra_qty: rowExtra,
                divide_by: rowDivideBy,
                sheet_qty: rowSheets,
                unit_cost: isCoating ? 1500 : (mp ? mp.unit_cost : 0),
                total_qty: rowTotal,
                notes: finalNotes
              });
            });
          } else if (newMats.length === 0) {
            const a7 = getA7Size();
            const defPrintSize = getDefaultPrintSize(formValues.category, a7, false, getValues('binding_type'), coverRules);
            const defRatio = calculatePaperDivision('A0', defPrintSize) || 4;
            newMats.push({
              material_name: '',
              size: 'A0',
              print_size: defPrintSize,
              press_sheet: (!catConfig?.has_cover && !catConfig?.has_pages) ? '1' : '',
              base_qty: Number(getValues('total_qty')) || 0,
              extra_qty: 0,
              total_qty: 0,
              divide_by: defRatio,
              sheet_qty: 0,
              unit_cost: 0,
              notes: ''
            });
          }
          setValue('materials', newMats);
          replaceMaterials(newMats);

          // Шинэ материалуудын суурь хуудсаар ажиллагааг шууд шинэчлэх
          const freshOps = getValues('operations') || [];
          const freshlySyncedOps = syncStandardProductionOperations(freshOps, {
            category: formValues.category,
            binding_type: getValues('binding_type'),
            total_qty: Number(getValues('total_qty')) || 0,
            total_pages: Number(getValues('total_pages')) || 0,
            cover_color: getValues('cover_color'),
            inner_color: getValues('inner_color'),
            materials: newMats,
            size: getValues('size')
          });
          setValue('operations', freshlySyncedOps);
          replaceOps(freshlySyncedOps);
        } catch (e) {
          console.error("Failed to parse default materials", e);
        }
      }
    }
  }, [formValues.category, prevCategory, productCategories, masterPrices, getValues, setValue]);

  const isQuickPrint = formValues.category === 'Түргэн хэвлэл' || formValues.category === 'Түргэн хэвлэл Konica';

  const activeKonicaTariff = useMemo<KonicaTariffResult | null>(() => {
    if (!isQuickPrint) return null;
    const m0 = formValues.materials?.[0];
    const matName = m0?.material_name || '';
    const sides = parseSidesFromColor(formValues.cover_color);
    const totalPages = Number(formValues.total_pages) || 1;
    const currentSize = formValues.size || 'А3 (8 гарах)';
    const grammage = parseGrammage(matName, konicaSubtype === 'OFFICIAL_BLANK' ? 100 : (konicaSubtype === 'BLACK_BOOK' ? 80 : 250));

    return getKonicaTariff({
      subtype: konicaSubtype,
      size: currentSize,
      grammage,
      sides,
      totalPages,
      paperType: konicaPaperType,
      roundedCorners: konicaRoundedCorners,
      materialName: matName
    });
  }, [
    isQuickPrint,
    konicaSubtype,
    formValues.size,
    formValues.cover_color,
    formValues.total_pages,
    formValues.materials,
    konicaPaperType,
    konicaRoundedCorners
  ]);

  // Total pages dynamic synchronization for multi-page Konica products
  useEffect(() => {
    if (!isQuickPrint) return;
    if (konicaSubtype === 'PRINT_MULTI_PAGE' || konicaSubtype === 'BLACK_BOOK') {
      const pages = Number(formValues.total_pages) || 1;
      const tResult = getKonicaTariff({
        subtype: konicaSubtype,
        size: formValues.size,
        sides: parseSidesFromColor(formValues.cover_color),
        totalPages: pages,
        materialName: formValues.materials?.[0]?.material_name
      });
      if (tResult && tResult.unitPrice > 0) {
        setValue('manual_unit_price', tResult.unitPrice);
      }
    }
  }, [formValues.total_pages, isQuickPrint, konicaSubtype, formValues.size, formValues.cover_color]);

  const handleSelectKonicaSubtype = (st: KonicaSubtype) => {
    setKonicaSubtype(st);
    const totalQ = Number(getValues('total_qty')) || 0;

    if (st === 'PRINT_SHEET') {
      setValue('binding_type', 'Бусад');
      setValue('total_pages', 1);
      const curSize = getValues('size') || 'А3 (8 гарах)';
      const norm = normalizeKonicaSize(curSize);
      const targetSize = norm === 'A4' ? 'А4' : 'А3 (8 гарах)';
      const divBy = norm === 'A4' ? 16 : 8;
      setValue('size', targetSize);

      const curMat = getValues('materials.0.material_name') || '';
      const curGram = parseGrammage(curMat, 250);
      const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes(String(curGram)) && p.item_name.includes('Шохойтой') && p.item_name.includes('A0')) || {
        item_name: `Шохойтой цаас ${curGram}гр A0 (889x1194)`,
        unit_cost: 1400
      };
      setValue('materials.0.material_name', targetPaper.item_name);
      setValue('materials.0.unit_cost', targetPaper.unit_cost);
      setValue('materials.0.print_size', targetSize);
      setValue('materials.0.divide_by', divBy);
      setValue('materials.0.press_sheet', '1');
      setValue('materials.0.base_qty', totalQ);
      setValue('materials.0.extra_qty', 0);
      setValue('materials.0.total_qty', totalQ);
      setValue('materials.0.sheet_qty', Math.ceil(totalQ / divBy));

      const tResult = getKonicaTariff({
        subtype: 'PRINT_SHEET',
        size: targetSize,
        grammage: curGram,
        sides: parseSidesFromColor(getValues('cover_color')),
        totalPages: 1
      });
      setValue('manual_unit_price', tResult.unitPrice);
    } else if (st === 'PRINT_MULTI_PAGE') {
      setValue('binding_type', 'Үдээстэй');
      setValue('size', 'А4');
      let pages = Number(getValues('total_pages')) || 0;
      if (pages <= 1) {
        pages = 8;
        setValue('total_pages', 8);
      }
      const sides = parseSidesFromColor(getValues('cover_color')) || 2;
      if (!getValues('cover_color')) setValue('cover_color', '4+4');

      const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes('157гр') && p.item_name.includes('Шохойтой') && p.item_name.includes('A0')) || {
        item_name: 'Шохойтой цаас 157гр A0 (889x1194)',
        unit_cost: 890
      };
      const sheetsPerCopy = sides === 2 ? Math.ceil(pages / 2) : pages;
      const totalSheets = totalQ * sheetsPerCopy;
      setValue('materials.0.material_name', targetPaper.item_name);
      setValue('materials.0.unit_cost', targetPaper.unit_cost);
      setValue('materials.0.print_size', 'А4');
      setValue('materials.0.divide_by', 16);
      setValue('materials.0.press_sheet', '1');
      setValue('materials.0.base_qty', totalSheets);
      setValue('materials.0.extra_qty', 0);
      setValue('materials.0.total_qty', totalSheets);
      setValue('materials.0.sheet_qty', Math.ceil(totalSheets / 16));

      const tResult = getKonicaTariff({
        subtype: 'PRINT_MULTI_PAGE',
        size: 'A4',
        grammage: 157,
        sides,
        totalPages: pages
      });
      setValue('manual_unit_price', tResult.unitPrice);
    } else if (st === 'OFFICIAL_BLANK') {
      setValue('binding_type', 'Бусад');
      setValue('total_pages', 1);
      const curSize = getValues('size');
      const targetSize = (curSize === 'A5' || curSize === 'А5') ? 'A5' : 'A4';
      setValue('size', targetSize);
      setValue('cover_color', '4+0');

      const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes('100гр') && p.item_name.includes('Офсет')) || {
        item_name: 'Офсет цаас 100гр A0 (889x1194)',
        unit_cost: 675
      };
      const divBy = targetSize === 'A5' ? 32 : 16;
      setValue('materials.0.material_name', targetPaper.item_name);
      setValue('materials.0.unit_cost', targetPaper.unit_cost);
      setValue('materials.0.print_size', targetSize);
      setValue('materials.0.divide_by', divBy);
      setValue('materials.0.press_sheet', '1');
      setValue('materials.0.base_qty', totalQ);
      setValue('materials.0.extra_qty', 0);
      setValue('materials.0.total_qty', totalQ);
      setValue('materials.0.sheet_qty', Math.ceil(totalQ / divBy));

      const tResult = getKonicaTariff({
        subtype: 'OFFICIAL_BLANK',
        size: targetSize
      });
      setValue('manual_unit_price', tResult.unitPrice);
    } else if (st === 'BUSINESS_CARD') {
      setValue('binding_type', 'Бусад');
      setValue('total_pages', 1);
      setValue('size', '90x50');
      if (!getValues('cover_color')) setValue('cover_color', '4+0');

      const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes('300гр') && p.item_name.includes('Мат')) || {
        item_name: 'Мат цаас 300гр A0 (889x1194)',
        unit_cost: 1800
      };
      setValue('materials.0.material_name', targetPaper.item_name);
      setValue('materials.0.unit_cost', targetPaper.unit_cost);
      setValue('materials.0.print_size', 'A2');
      setValue('materials.0.divide_by', 4);
      setValue('materials.0.press_sheet', '1');
      const baseCut = Math.ceil(totalQ / 40);
      setValue('materials.0.base_qty', baseCut);
      setValue('materials.0.extra_qty', 0);
      setValue('materials.0.total_qty', baseCut);
      setValue('materials.0.sheet_qty', Math.ceil(baseCut / 4));

      const tResult = getKonicaTariff({
        subtype: 'BUSINESS_CARD',
        paperType: konicaPaperType,
        sides: parseSidesFromColor(getValues('cover_color')),
        roundedCorners: konicaRoundedCorners
      });
      setValue('manual_unit_price', tResult.unitPrice);
    } else if (st === 'BLACK_BOOK') {
      setValue('binding_type', 'Үдээстэй');
      const curSize = getValues('size');
      const norm = normalizeKonicaSize(curSize);
      const targetSize = norm === 'A3' ? 'A3' : (norm === 'A5' ? 'A5' : 'A4');
      setValue('size', targetSize);
      setValue('cover_color', '1+1');
      let pages = Number(getValues('total_pages')) || 0;
      if (pages <= 1) {
        pages = 20;
        setValue('total_pages', 20);
      }

      const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes('шар') && p.item_name.includes('80гр')) || {
        item_name: 'Номын шар Хөнгөн 80гр A0 (889x1194)',
        unit_cost: 510
      };
      const divBy = targetSize === 'A3' ? 8 : (targetSize === 'A5' ? 32 : 16);
      const sheetsPerCopy = Math.ceil(pages / 2);
      const totalSheets = totalQ * sheetsPerCopy;
      setValue('materials.0.material_name', targetPaper.item_name);
      setValue('materials.0.unit_cost', targetPaper.unit_cost);
      setValue('materials.0.print_size', targetSize);
      setValue('materials.0.divide_by', divBy);
      setValue('materials.0.press_sheet', '1');
      setValue('materials.0.base_qty', totalSheets);
      setValue('materials.0.extra_qty', 0);
      setValue('materials.0.total_qty', totalSheets);
      setValue('materials.0.sheet_qty', Math.ceil(totalSheets / divBy));

      const tResult = getKonicaTariff({
        subtype: 'BLACK_BOOK',
        size: targetSize,
        sides: 2,
        totalPages: pages
      });
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const handleSelectKonicaGrammage = (gram: number) => {
    const targetPaper = masterPrices.find(p => p.category === 'Цаас' && p.item_name.includes(String(gram)) && p.item_name.includes('Шохойтой') && p.item_name.includes('A0')) || {
      item_name: `Шохойтой цаас ${gram}гр A0 (889x1194)`,
      unit_cost: 1400
    };
    setValue('materials.0.material_name', targetPaper.item_name);
    setValue('materials.0.unit_cost', targetPaper.unit_cost);

    const tResult = getKonicaTariff({
      subtype: konicaSubtype,
      size: getValues('size'),
      grammage: gram,
      sides: parseSidesFromColor(getValues('cover_color')),
      totalPages: Number(getValues('total_pages')) || 1,
      paperType: konicaPaperType,
      roundedCorners: konicaRoundedCorners,
      materialName: targetPaper.item_name
    });
    if (tResult) {
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const handleSelectKonicaSides = (sides: 1 | 2) => {
    const newColor = sides === 2 ? '4+4' : '4+0';
    setValue('cover_color', newColor);

    const m0 = getValues('materials.0');
    const tResult = getKonicaTariff({
      subtype: konicaSubtype,
      size: getValues('size'),
      sides,
      totalPages: Number(getValues('total_pages')) || 1,
      paperType: konicaPaperType,
      roundedCorners: konicaRoundedCorners,
      materialName: m0?.material_name
    });
    if (tResult) {
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const handleSelectKonicaSize = (sz: string) => {
    setValue('size', sz);
    let divBy = 8;
    if (sz.includes('6')) divBy = 6;
    else if (sz.includes('480') || sz.includes('5')) divBy = 5;
    else if (sz.includes('A4') || sz.includes('А4')) divBy = 16;
    else if (sz.includes('A5') || sz.includes('А5')) divBy = 32;

    setValue('materials.0.print_size', sz);
    setValue('materials.0.divide_by', divBy);
    const totalQ = Number(getValues('total_qty')) || 0;
    setValue('materials.0.sheet_qty', Math.ceil(Number(getValues('materials.0.total_qty') || totalQ) / divBy));

    const m0 = getValues('materials.0');
    const tResult = getKonicaTariff({
      subtype: konicaSubtype,
      size: sz,
      sides: parseSidesFromColor(getValues('cover_color')),
      totalPages: Number(getValues('total_pages')) || 1,
      paperType: konicaPaperType,
      roundedCorners: konicaRoundedCorners,
      materialName: m0?.material_name
    });
    if (tResult) {
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const handleSelectCardType = (cardType: string) => {
    setKonicaPaperType(cardType);
    const tResult = getKonicaTariff({
      subtype: 'BUSINESS_CARD',
      paperType: cardType,
      sides: parseSidesFromColor(getValues('cover_color')),
      roundedCorners: konicaRoundedCorners
    });
    if (tResult) {
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const handleToggleRoundedCorners = () => {
    const nextVal = !konicaRoundedCorners;
    setKonicaRoundedCorners(nextVal);
    const tResult = getKonicaTariff({
      subtype: 'BUSINESS_CARD',
      paperType: konicaPaperType,
      sides: parseSidesFromColor(getValues('cover_color')),
      roundedCorners: nextVal
    });
    if (tResult) {
      setValue('manual_unit_price', tResult.unitPrice);
    }
  };

  const pricingParams = {
    total_product_qty: Number(formValues.total_qty) || 0,
    materials: formValues.materials || [],
    operations: formValues.operations || [],
    outsourced: formValues.outsourced || [],
    profit_margin: Number(formValues.profit_margin) || 0,
    has_vat: formValues.has_vat || false,
    print_cost: Number(formValues.print_cost) || 0,
    design_cost: Number(formValues.design_cost) || 0,
    manual_unit_price: (formValues.manual_unit_price !== undefined && formValues.manual_unit_price !== null && formValues.manual_unit_price !== '' as any)
      ? Number(formValues.manual_unit_price)
      : null,
  };

  const prices = usePriceCalculator(pricingParams);

  const [displayUnitPrice, setDisplayUnitPrice] = useState<string>('');

  useEffect(() => {
    const calcPlates = (colorStr: string, pressSheet: number, divisions: number, isCover: boolean = false) => {
      if (!colorStr || !pressSheet) return 0;
      const match = colorStr.match(/(\d+)\s*\+\s*(\d+)/);
      if (!match) {
        const lower = colorStr.toLowerCase().trim();
        if (['алтлаг', 'бронз', 'мөнгөлөг'].includes(lower)) {
          const fullSheets = Math.floor(pressSheet);
          const fraction = pressSheet - fullSheets;
          const totalSetups = fullSheets + (fraction > 0 ? 1 : 0);
          return totalSetups * 1;
        }
        return 0;
      }
      const front = parseInt(match[1], 10) || 0;
      const back = parseInt(match[2], 10) || 0;
      const platesPerFull = front + back;
      if (platesPerFull === 0) return 0;

      // 1. Хавтас (Cover) - Хэзээ ч татаж хөмрөх (work-and-turn) нэг хэвэнд хоёр талыг хуваадаггүй:
      // Урд өнгө (front) + арын өнгө (back, +-ийн ард авсан утга) = front + back хавтан бүтнээр шаардагдана.
      // Жишээ нь: 4+0 -> 4, 4+1 -> 5, 4+2 -> 6, 4+4 -> 8, 1+1 -> 2 хавтан.
      if (isCover) {
        const fullSheets = Math.floor(pressSheet);
        const fraction = pressSheet - fullSheets;
        const totalSetups = fullSheets + (fraction > 0 ? 1 : 0);
        return totalSetups * platesPerFull;
      }

      // 2. Дотор хуудас (Inner pages):
      const fullSheets = Math.floor(pressSheet);
      const fraction = pressSheet - fullSheets;

      let fractionalSetups = 0;
      if (fraction > 0) {
        const fractionLeaves = Math.round(fraction * divisions);
        fractionalSetups = popcount(fractionLeaves);
      }

      // Дотор хуудасны бутархай хуудас нь зөвхөн урд ар өнгө ижил (1+1, 4+4) үед л
      // татаж хөмрөх (work-and-turn) боломжтой (front хавтан).
      // Харин 4+1, 4+2, 2+1 гэх мэт урд ар өнгө зөрүүтэй үед татаж хөмрөх боломжгүй тул
      // заавал front + back хавтан бүтнээр шаардагдана.
      const platesPerFraction = (front === back && front > 0) ? front : (front + back);
      return (fullSheets * platesPerFull) + (fractionalSetups * platesPerFraction);
    };

    // 1. Purge any lingering CTP from operations (CTP is now exclusively in Materials)
    const ops = getValues('operations') || [];
    if (ops.some(o => (o.operation_name || '').startsWith('CTP хавтан'))) {
      const cleanOps = ops.filter(o => !(o.operation_name || '').startsWith('CTP хавтан'));
      setValue('operations', cleanOps);
      replaceOps(cleanOps);
    }

    const category = formValues.category || '';
    const currentTotalQty = Number(formValues.total_qty) || 0;
    const NON_CTP_CATEGORIES = [
      'Түргэн хэвлэл Konica',
      'Даралт',
      'Промо',
      'Түргэн хэвлэл'
    ];
    if (NON_CTP_CATEGORIES.includes(category) || currentTotalQty === 0) {
      const mats = formValues.materials || [];
      const hasCtp = mats.some(m => {
        const aux = getMaterialType(m.material_name, m.notes);
        return aux.type === 'ctp';
      });
      if (hasCtp) {
        const cleanMats = mats.filter(m => {
          const aux = getMaterialType(m.material_name, m.notes);
          return aux.type !== 'ctp';
        });
        setValue('materials', cleanMats);
        replaceMaterials(cleanMats);
      }
      return;
    }

    const b1 = formValues.cover_color;
    const b2 = formValues.inner_color;
    const mats = formValues.materials || [];
    const ctpPriceStr = constants.find(c => c.type === 'CTP_PLATE_PRICE')?.value || '8800';
    const ctpPrice = Number(ctpPriceStr) || 8800;
    const ctpPriceSmallStr = constants.find(c => c.type === 'CTP_PLATE_PRICE_SMALL')?.value || '6800';
    const ctpPriceSmall = Number(ctpPriceSmallStr) || 6800;
    const currentA7Size = formValues.size === 'Custom' ? `${formValues.custom_width || 0}x${formValues.custom_height || 0}` : (formValues.size || 'A5');
    const { coverColor: defCoverColor, innerColor: defInnerColor } = getDefaultColorsForCategory(category);

    // Group required CTP plates by plate size (65x55, 74.5x60.5, 76x60.5)
    interface CtpComp {
      role: 'cover' | 'inner' | 'main';
      roleLabel: string;
      printSize: string;
      pressSheet: string;
      plates: number;
      defaultSize: '65x55' | '74.5x60.5' | '76x60.5';
    }

    const ctpComponents: CtpComp[] = [];

    mats.forEach((m, i) => {
      const aux = getMaterialType(m.material_name, m.notes);
      if (!m.material_name || !m.material_name.trim() || aux.isNonPrinted || aux.type === 'coating' || aux.type === 'strap' || aux.type === 'ctp') return;

      const isCover = Boolean(m.is_cover);
      const isInner = !isCover && isInnerPageMaterial(m, category, productCategories);
      const isSingleSheet = isCover || !isInner;
      const isBag = category === 'Тор' || category === 'Цаасан тор' || (formValues.size && formValues.size.startsWith('Тор'));
      const isBrochure = category === 'Брошур' || category?.includes('Брошур') || (formValues.product_name && formValues.product_name.includes('Брошур'));

      const effectiveCoverColor = b1 || defCoverColor || '4+0';
      const effectiveInnerColor = b2 || defInnerColor || (category === 'Ном хар' || category === 'Дэвтэр' ? '1+1' : '4+4');

      const colorToUse = isCover
        ? effectiveCoverColor
        : (isInner
          ? effectiveInnerColor
          : (b1 || b2 || (isBag ? '4+0' : (isBrochure ? '4+4' : (defCoverColor || '4+0')))));

      let printSize = m.print_size;
      if (!printSize) {
        printSize = isCover
          ? getDefaultPrintSize(category, currentA7Size, true, formValues.binding_type, coverRules)
          : (isBag ? 'B2' : (isBrochure ? 'A2' : getDefaultPrintSize(category, currentA7Size, false, formValues.binding_type, coverRules)));
      }

      // Safeguard for multi-page inner sheets: print size must follow product size family!
      if (isInner) {
        if (currentA7Size.toUpperCase().startsWith('B') && printSize.toUpperCase().startsWith('A')) {
          printSize = 'B2';
        } else if (currentA7Size.toUpperCase().startsWith('A') && printSize.toUpperCase().startsWith('B')) {
          printSize = 'A2';
        }
      }

      const divisions = calculatePaperDivision(printSize, currentA7Size) || 1;
      let mPressSheet = (Number(m.press_sheet) > 0 && !isNaN(Number(m.press_sheet))) ? Number(m.press_sheet) : 1;
      if (isInner) {
        const b4 = Number(formValues.total_pages !== undefined ? formValues.total_pages : getValues('total_pages')) || 0;
        if (b4 > 0) {
          const calcPress = calculateInnerPressSheet(b4, printSize, currentA7Size);
          if (calcPress > 0) mPressSheet = calcPress;
        }
      }
      const plates = calcPlates(colorToUse, mPressSheet, divisions, isSingleSheet);

      if (plates > 0) {
        // Plate sizing logic based on printing press standards:
        // 1-color (1+1, 1+0) or small format size (65*55, 65x43) -> Ryobi press: 65x55 plate (6,800₮)
        // Multi-color (4+4, 4+0, etc.) on B-size -> Komori B-format: 74.5*60.5 plate (8,800₮)
        // Multi-color on A-size or others -> Komori A-format: 76*60.5 plate (8,800₮)
        const is1Color = colorToUse === '1+1' || colorToUse === '1+0' || colorToUse === '0+1' || ['алтлаг', 'бронз', 'мөнгөлөг'].includes(colorToUse.toLowerCase().trim());
        const isSmallFormatSize = printSize === '65*55' || printSize === '65x55' || printSize === '65x43' || printSize === '65*43';
        const isSmallPlate = is1Color || (isSmallFormatSize && !colorToUse?.startsWith('4+') && !colorToUse?.startsWith('5+') && !colorToUse?.startsWith('3+'));

        const defaultSize: '65x55' | '74.5x60.5' | '76x60.5' = isSmallPlate
          ? '65x55'
          : (printSize.toUpperCase().startsWith('B') ? '74.5x60.5' : '76x60.5');

        ctpComponents.push({
          role: isCover ? 'cover' : (isInner ? 'inner' : 'main'),
          roleLabel: isCover ? 'Хавтас' : (isInner ? 'Дотор' : (isBag ? 'Тор' : (isBrochure ? 'Брошур' : (category || 'Үндсэн')))),
          printSize,
          pressSheet: String(mPressSheet || m.press_sheet || '1'),
          plates,
          defaultSize
        });
      }
    });

    const regularMats = mats.filter(m => {
      const aux = getMaterialType(m.material_name, m.notes);
      return aux.type !== 'ctp';
    });
    const currentCtpMats = mats.filter(m => {
      const aux = getMaterialType(m.material_name, m.notes);
      return aux.type === 'ctp';
    });

    // Group components by final CTP plate size
    // Standard rule: Same size plates are merged into 1 row with combined plate count.
    // Different size plates are kept in separate rows.
    const groupedByPlateSize: Record<string, {
      size: '65x55' | '74.5x60.5' | '76x60.5';
      totalPlates: number;
      notesList: string[];
      printSizes: string[];
      pressSheets: string[];
      isManual: boolean;
    }> = {};

    ctpComponents.forEach((comp, idx) => {
      let finalSize = comp.defaultSize;

      // Check if user manually selected a size on existing CTP rows
      if (currentCtpMats.length === 1 && (currentCtpMats[0] as any).is_manual_size) {
        finalSize = normalizeCtpSize(currentCtpMats[0].size);
      } else if (currentCtpMats.length > 1) {
        const matchingCtp = currentCtpMats.find(c => (c.notes || '').includes(comp.roleLabel)) || currentCtpMats[idx];
        if (matchingCtp && (matchingCtp as any).is_manual_size) {
          finalSize = normalizeCtpSize(matchingCtp.size);
        }
      }

      if (!groupedByPlateSize[finalSize]) {
        groupedByPlateSize[finalSize] = {
          size: finalSize,
          totalPlates: 0,
          notesList: [],
          printSizes: [],
          pressSheets: [],
          isManual: currentCtpMats.some(c => normalizeCtpSize(c.size) === finalSize && (c as any).is_manual_size)
        };
      }

      groupedByPlateSize[finalSize].totalPlates += comp.plates;
      groupedByPlateSize[finalSize].notesList.push(`${comp.roleLabel} (${comp.plates} ш)`);
      if (comp.printSize && !groupedByPlateSize[finalSize].printSizes.includes(comp.printSize)) {
        groupedByPlateSize[finalSize].printSizes.push(comp.printSize);
      }
      if (comp.pressSheet) {
        groupedByPlateSize[finalSize].pressSheets.push(comp.pressSheet);
      }
    });

    const targetCtpList = Object.values(groupedByPlateSize).map(g => {
      const platePrice = g.size === '65x55' ? ctpPriceSmall : ctpPrice;
      const displayPressSheet = g.pressSheets.length === 1 ? g.pressSheets[0] : '1';
      return {
        material_name: `CTP хавтан (${g.size})`,
        size: g.size,
        print_size: g.printSizes.join(', ') || 'A2',
        press_sheet: displayPressSheet,
        base_qty: g.totalPlates,
        extra_qty: 0,
        total_qty: g.totalPlates,
        divide_by: 1,
        sheet_qty: g.totalPlates,
        unit_cost: platePrice,
        notes: g.notesList.join(' + '),
        is_cover: false,
        is_manual_size: g.isManual
      };
    });

    // Check if currentCtpMats matches targetCtpList
    let hasDiff = currentCtpMats.length !== targetCtpList.length;
    if (!hasDiff) {
      for (let j = 0; j < targetCtpList.length; j++) {
        const cur = currentCtpMats[j];
        const tgt = targetCtpList[j];
        if (
          cur.material_name !== tgt.material_name ||
          normalizeCtpSize(cur.size) !== tgt.size ||
          cur.print_size !== tgt.print_size ||
          cur.press_sheet !== tgt.press_sheet ||
          Number(cur.sheet_qty) !== tgt.sheet_qty ||
          Number(cur.base_qty) !== tgt.base_qty ||
          Number(cur.total_qty) !== tgt.total_qty ||
          Number(cur.unit_cost) !== tgt.unit_cost ||
          cur.notes !== tgt.notes ||
          Number(cur.divide_by) !== 1
        ) {
          hasDiff = true;
          break;
        }
      }
    }

    if (hasDiff) {
      const nextMats = [...regularMats, ...targetCtpList];
      setValue('materials', nextMats);
      replaceMaterials(nextMats);
    }
  }, [formValues.materials, formValues.cover_color, formValues.inner_color, formValues.binding_type, formValues.size, formValues.custom_width, formValues.custom_height, formValues.category, formValues.total_pages, formValues.total_qty, productCategories, constants, getValues, setValue]);

  useEffect(() => {
    const currentRounded = Math.round(prices.unitPrice).toString();
    if (Math.abs(Number(displayUnitPrice) - prices.unitPrice) > 1) {
      setDisplayUnitPrice(currentRounded);
    }
  }, [prices.unitPrice, displayUnitPrice]);

  useEffect(() => {
    let perUnitCost = 0;
    let fixedCtpCost = 0;

    const parsePrice = (str: any) => {
      if (!str) return NaN;
      const s = String(str).trim();
      if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
      const num = Number(s);
      return isNaN(num) ? NaN : num;
    };

    const getColorsCount = (colorStr: string) => {
      if (!colorStr) return 0;
      const match = colorStr.match(/(\d+)\s*\+\s*(\d+)/);
      if (match) return Number(match[1]) + Number(match[2]);
      const single = colorStr.match(/(\d+)/);
      if (single) return Number(single[1]);
      return 1;
    };

    if (formValues.cover_color) {
      const c = groupedConstants['COVER_COLOR']?.find((x: any) => x.value === formValues.cover_color);
      const parsedPrice = c ? parsePrice(c.description) : NaN;
      if (!isNaN(parsedPrice) && parsedPrice > 0) {
        const coverMats = formValues.materials?.filter((m: any) => {
          if (!m.is_cover) return false;
          const aux = getMaterialType(m.material_name, m.notes);
          return aux.type !== 'ctp';
        }) || [];
        let totalCoverSetups = 0;
        const a7 = getA7Size();
        coverMats.forEach((m: any) => {
          const m4 = Number(m.press_sheet) || 0;
          const divs = calculatePaperDivision(m.print_size || 'A2', a7) || 1;
          totalCoverSetups += calculateSetups(m4, divs);
        });
        if (totalCoverSetups === 0) totalCoverSetups = 1;
        fixedCtpCost += parsedPrice * totalCoverSetups * getColorsCount(formValues.cover_color);
      } else {
        const p = masterPrices.find((x: any) => x.category === 'Хавтасны өнгө' && x.item_name === formValues.cover_color);
        if (p) perUnitCost += p.unit_cost;
      }
    }

    if (formValues.inner_color) {
      const c = groupedConstants['INNER_COLOR']?.find((x: any) => x.value === formValues.inner_color);
      const parsedPrice = c ? parsePrice(c.description) : NaN;
      if (!isNaN(parsedPrice) && parsedPrice > 0) {
        const innerMats = formValues.materials?.filter((m: any) => {
          if (m.is_cover) return false;
          const aux = getMaterialType(m.material_name, m.notes);
          return !aux.isNonPrinted && aux.type !== 'coating' && aux.type !== 'strap' && aux.type !== 'ctp';
        }) || [];
        let totalInnerSetups = 0;
        const a7 = getA7Size();
        innerMats.forEach((m: any) => {
          const m4 = Number(m.press_sheet) || 0;
          const divs = calculatePaperDivision(m.print_size || 'A2', a7) || 1;
          totalInnerSetups += calculateSetups(m4, divs);
        });
        if (totalInnerSetups === 0) totalInnerSetups = 1;
        fixedCtpCost += parsedPrice * totalInnerSetups * getColorsCount(formValues.inner_color);
      } else {
        const p = masterPrices.find((x: any) => x.category === 'Дотор өнгө' && x.item_name === formValues.inner_color);
        if (p) perUnitCost += p.unit_cost;
      }
    }

    const finalCost = (perUnitCost * (Number(formValues.total_qty) || 0)) + fixedCtpCost;
    setValue('print_cost', finalCost);
  }, [formValues.cover_color, formValues.inner_color, formValues.total_qty, formValues.materials, masterPrices, setValue, groupedConstants]);

  const recalculateMaterialsOnSizeChange = (newSize: string, w?: number, h?: number) => {
    let a7 = newSize;
    if (newSize === 'Custom' && w && h) {
      a7 = `${w}x${h}`;
    }
    const b4 = Number(getValues('total_pages')) || 0;
    const a6 = Number(getValues('total_qty')) || 0;
    const bt = getValues('binding_type') || '';
    const cat = getValues('category');
    const materials = getValues('materials') || [];
    const isQuickPrint = cat === 'Түргэн хэвлэл' || cat === 'Түргэн хэвлэл Konica';

    if (isQuickPrint) {
      materials.forEach((m, index) => {
        const aux = getMaterialType(m.material_name, m.notes);
        if (aux.type === 'ctp') return;

        let qPrintSize = 'А3 (8 гарах)';
        let qDivBy = 8;
        if (newSize.includes('6 гарах') || newSize.includes('(6')) {
          qPrintSize = 'А3 (6 гарах)';
          qDivBy = 6;
        } else if (newSize.includes('480') || newSize.includes('320') || newSize.includes('5 гарна') || newSize.includes('5 гарах') || newSize.includes('(5')) {
          qPrintSize = '480х320 (А0-оос 5 гарна)';
          qDivBy = 5;
        } else if (newSize === 'A4' || newSize.startsWith('A4') || newSize === 'А4' || newSize.startsWith('А4')) {
          qPrintSize = 'А4';
          const src = m.size || (m.material_name ? parseMaterial(m.material_name).sizeName : 'A0') || 'A0';
          qDivBy = (src.includes('A4') || src.includes('А4')) ? 1 : 16;
        } else {
          qPrintSize = 'А3 (8 гарах)';
          qDivBy = 8;
        }

        setValue(`materials.${index}.print_size`, qPrintSize);
        setValue(`materials.${index}.divide_by`, qDivBy);
        setValue(`materials.${index}.press_sheet`, '1');
        setValue(`materials.${index}.base_qty`, a6);
        setValue(`materials.${index}.extra_qty`, 0);
        setValue(`materials.${index}.total_qty`, a6);
        setValue(`materials.${index}.sheet_qty`, Math.ceil(a6 / qDivBy));
      });
      return;
    }

    materials.forEach((m, index) => {
      const aux = getMaterialType(m.material_name, m.notes);
      if (aux.isAux) {
        const specs = getHardcoverAuxiliarySpecs(a7);
        if (aux.type === 'cardboard') {
          const isCalendar = formValues.category === 'Календар' || formValues.category === 'Календарь' || formValues.binding_type === 'Спираль' || cat === 'Календар' || cat === 'Календарь' || bt === 'Спираль';
          const cDiv = isCalendar ? (specs.standCardboardDiv || 8) : specs.cardboardDiv;
          const cardboardPieces = isCalendar ? a6 : a6 * 2;
          setValue(`materials.${index}.divide_by`, cDiv);
          setValue(`materials.${index}.press_sheet`, '1');
          setValue(`materials.${index}.print_size`, '');
          setValue(`materials.${index}.notes`, isCalendar ? `Суурийн картон (${cDiv}ш гарна)` : `Хатуу хавтасны картон (${cDiv}ш гарна)`);
          const sheets = Math.ceil(cardboardPieces / cDiv);
          setValue(`materials.${index}.base_qty`, cardboardPieces);
          setValue(`materials.${index}.total_qty`, cardboardPieces);
          setValue(`materials.${index}.sheet_qty`, sheets);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'spiral_wire') {
          const loops = getSpiralLoops(a7);
          const totalLoops = a6 * loops;
          setValue(`materials.${index}.divide_by`, 1);
          setValue(`materials.${index}.press_sheet`, '—');
          setValue(`materials.${index}.print_size`, '');
          setValue(`materials.${index}.notes`, `Спираль нуруу (${loops} нүх)`);
          setValue(`materials.${index}.base_qty`, totalLoops);
          setValue(`materials.${index}.total_qty`, totalLoops);
          setValue(`materials.${index}.sheet_qty`, totalLoops);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'stand_lining') {
          const lDiv = specs.standLiningDiv || 7;
          setValue(`materials.${index}.divide_by`, lDiv);
          setValue(`materials.${index}.press_sheet`, '—');
          setValue(`materials.${index}.print_size`, '');
          setValue(`materials.${index}.notes`, `Суурийн дотор цаас (Под)`);
          setValue(`materials.${index}.base_qty`, a6);
          setValue(`materials.${index}.total_qty`, a6);
          setValue(`materials.${index}.sheet_qty`, Math.ceil(a6 / lDiv));
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'endpaper_plain') {
          setValue(`materials.${index}.divide_by`, specs.endpaperDiv);
          setValue(`materials.${index}.press_sheet`, '1');
          setValue(`materials.${index}.print_size`, '');
          setValue(`materials.${index}.notes`, `Хэвлэлгүй форзац (${specs.endpaperDiv}ш гарна)`);
          const sheets = Math.ceil(a6 / specs.endpaperDiv);
          setValue(`materials.${index}.sheet_qty`, sheets);
          setValue(`materials.${index}.total_qty`, a6);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'endpaper_printed') {
          const epTotal = (a6 * specs.endpaperPrinted.baseMultiplier) + specs.endpaperPrinted.extra;
          const epSheets = Math.ceil(epTotal / specs.endpaperPrinted.divBy);
          setValue(`materials.${index}.print_size`, specs.endpaperPrinted.printSize);
          setValue(`materials.${index}.press_sheet`, specs.endpaperPrinted.pressSheet);
          setValue(`materials.${index}.extra_qty`, specs.endpaperPrinted.extra);
          setValue(`materials.${index}.total_qty`, epTotal);
          setValue(`materials.${index}.divide_by`, specs.endpaperPrinted.divBy);
          setValue(`materials.${index}.sheet_qty`, epSheets);
          return;
        }
        if (aux.type === 'endpaper_super') {
          const superSpecs = getSuperCoverSpecs(a7);
          setValue(`materials.${index}.divide_by`, superSpecs.endpaperDiv);
          setValue(`materials.${index}.press_sheet`, '1');
          setValue(`materials.${index}.print_size`, '');
          setValue(`materials.${index}.notes`, `Супер хавтасны форзац 157гр (${superSpecs.endpaperDiv} хуваалт)`);
          const sheets = Math.ceil(a6 / superSpecs.endpaperDiv);
          setValue(`materials.${index}.sheet_qty`, sheets);
          setValue(`materials.${index}.total_qty`, a6);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'super_cover') {
          const superSpecs = getSuperCoverSpecs(a7);
          const coverTotal = a6 + 100;
          setValue(`materials.${index}.print_size`, superSpecs.coverPrintSize);
          setValue(`materials.${index}.divide_by`, superSpecs.coverDiv);
          setValue(`materials.${index}.press_sheet`, '1');
          setValue(`materials.${index}.notes`, `Супер хавтас 250гр (${superSpecs.coverPrintSize}, ${superSpecs.coverDiv} хуваалт)`);
          setValue(`materials.${index}.extra_qty`, 100);
          setValue(`materials.${index}.total_qty`, coverTotal);
          setValue(`materials.${index}.sheet_qty`, Math.ceil(coverTotal / superSpecs.coverDiv));
          return;
        }
        if (aux.type === 'capital') {
          const capMeters = Math.ceil(a6 / specs.headbandDiv);
          setValue(`materials.${index}.divide_by`, specs.headbandDiv);
          setValue(`materials.${index}.sheet_qty`, capMeters);
          setValue(`materials.${index}.notes`, `Номын капитал (${a6}ш / ${specs.headbandDiv})`);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'ribbon') {
          const ribMeters = Math.ceil(a6 * specs.ribbonLength);
          setValue(`materials.${index}.sheet_qty`, ribMeters);
          setValue(`materials.${index}.notes`, `Хавчуурга тууз (${Math.round(specs.ribbonLength * 100)}см)`);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'strap') {
          setValue(`materials.${index}.sheet_qty`, a6 * 2);
          setValue(`materials.${index}.total_qty`, a6 * 2);
          setValue(`materials.${index}.extra_qty`, 0);
          return;
        }
        if (aux.type === 'coating' || aux.type === 'ctp') {
          return;
        }
      }

      const isCover = isCoverMaterial(m);
      const effectiveBt = bt || (isCover ? 'Наалттай' : '');
      const coverLogic = isCover ? getCoverLogic(a7, effectiveBt, coverRules) : null;
      if (isCover && !m.is_cover) {
        setValue(`materials.${index}.is_cover`, true);
      }
      let m4 = 0;
      let divBy = Number(m.divide_by) || 1;

      if (coverLogic) {
        m4 = coverLogic.pressSheet;
        divBy = coverLogic.divideBy;
        setValue(`materials.${index}.press_sheet`, String(m4));
        setValue(`materials.${index}.divide_by`, divBy);
        if (coverLogic.printSize) {
          setValue(`materials.${index}.print_size`, coverLogic.printSize);
        }
      } else if (isCover) {
        m4 = Number(m.press_sheet) || 1;
        let effectivePrintSize = getDefaultPrintSize(cat, a7, true, bt, coverRules);
        setValue(`materials.${index}.print_size`, effectivePrintSize);
        const sourceSize = m.size || (m.material_name ? parseMaterial(m.material_name).sizeName : 'A0') || 'A0';
        const matDivs = calculatePaperDivision(sourceSize, effectivePrintSize);
        if (matDivs > 0) {
          setValue(`materials.${index}.divide_by`, matDivs);
          divBy = matDivs;
        }
      } else if (isInnerPageMaterial(m, cat, productCategories)) {
        let effectivePrintSize = getDefaultPrintSize(cat, a7, false, bt, coverRules);
        setValue(`materials.${index}.print_size`, effectivePrintSize);
        if (effectivePrintSize && a7) {
          const sourceSize = m.size || (m.material_name ? parseMaterial(m.material_name).sizeName : 'A0') || 'A0';
          const matDivs = calculatePaperDivision(sourceSize, effectivePrintSize);
          if (matDivs > 0) {
            setValue(`materials.${index}.divide_by`, matDivs);
            divBy = matDivs;
          }

          m4 = calculateInnerPressSheet(b4, effectivePrintSize, a7);
          setValue(`materials.${index}.press_sheet`, String(m4));
        }
      } else {
        m4 = Number(m.press_sheet) || 1;
        setValue(`materials.${index}.press_sheet`, String(m4));
        let effectivePrintSize = getDefaultPrintSize(cat, a7, false, bt, coverRules);
        setValue(`materials.${index}.print_size`, effectivePrintSize);
        const sourceSize = m.size || (m.material_name ? parseMaterial(m.material_name).sizeName : 'A0') || 'A0';
        const matDivs = calculatePaperDivision(sourceSize, effectivePrintSize);
        if (matDivs > 0) {
          setValue(`materials.${index}.divide_by`, matDivs);
          divBy = matDivs;
        }
      }

      if (m4 > 0) {
        const isDividedCat = cat === 'Брошур' || cat === 'Флаер' || cat === 'Хортой маягт' || cat === 'Нэрийн хуудас';
        const printSizeForDivs = coverLogic?.printSize || (isCover ? getDefaultPrintSize(cat, a7, true, bt, coverRules) : getDefaultPrintSize(cat, a7, false, bt, coverRules));
        const divs = calculatePaperDivision(printSizeForDivs, a7) || 1;
        const base = isDividedCat ? Math.ceil(a6 / divs) : (Number(m.base_qty) > 0 ? Number(m.base_qty) : a6);
        if (base > 0 && Number(m.base_qty) !== base) {
          setValue(`materials.${index}.base_qty`, base);
        }
        const isManualExtra = Boolean(m.is_manual_extra);
        const rowColor = isCover ? formValues.cover_color : formValues.inner_color;
        const extra = (isManualExtra && m.extra_qty !== undefined && Number(m.extra_qty) >= 0)
          ? Number(m.extra_qty)
          : calculateMakeready(base, { category: cat, isCover, color: rowColor });
        if (!isManualExtra) {
          setValue(`materials.${index}.extra_qty`, extra);
        }
        const setups = calculateSetups(m4, divs);
        const total = (base * m4) + (extra * setups);
        setValue(`materials.${index}.total_qty`, total);
        if (!evaluateDynamicFormula(index, { size: a7 })) {
          setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy));
        }
      }
    });

    const existingOps = getValues('operations') || [];
    const newOpName = getHardcoverAuxiliarySpecs(a7).opName;

    const opIdx = existingOps.findIndex(o => o.operation_name?.includes('Хатуу хавтас'));
    if (opIdx >= 0) {
      const curCost = Number(existingOps[opIdx].unit_cost) || 0;
      setValue(`operations.${opIdx}.operation_name`, newOpName);
      setValue(`operations.${opIdx}.unit_cost`, curCost);
      setValue(`operations.${opIdx}.is_pricing`, curCost > 0);
      setValue(`operations.${opIdx}.notes`, `${a7} хатуу хавтас угсрах, наах`);
    }

    const updatedMats = getValues('materials') || [];
    setValue('materials', updatedMats);
    replaceMaterials(updatedMats);

    const currentOps = getValues('operations') || [];
    const syncedOps = syncStandardProductionOperations(currentOps, {
      category: cat,
      binding_type: bt,
      total_qty: a6,
      total_pages: b4,
      cover_color: getValues('cover_color'),
      inner_color: getValues('inner_color'),
      materials: updatedMats,
      size: a7
    });
    setValue('operations', syncedOps);
    replaceOps(syncedOps);
  };

  const handleAddHardcoverAuxiliary = (overrideOptions?: { isPrintedEndpaper?: boolean; hasRibbon?: boolean }) => {
    const size = (getValues('size') || 'A5').toUpperCase();
    const totalQty = Number(getValues('total_qty')) || 0;
    const isPrintedEndpaper = overrideOptions?.isPrintedEndpaper !== undefined
      ? overrideOptions.isPrintedEndpaper
      : !!getValues('has_printed_endpaper');
    const hasRibbon = overrideOptions?.hasRibbon !== undefined
      ? overrideOptions.hasRibbon
      : !!getValues('has_bookmark');

    const specs = getHardcoverAuxiliarySpecs(size);
    const cardboardDiv = specs.cardboardDiv;
    const endpaperDiv = specs.endpaperDiv;
    const endpaperPrinted = specs.endpaperPrinted;
    const headbandDiv = specs.headbandDiv;
    const ribbonLength = specs.ribbonLength;

    const opName = specs.opName;

    const existingMaterials = getValues('materials') || [];
    const cleanMaterials = existingMaterials.filter(m => {
      const name = (m.material_name || '').toLowerCase();
      const notes = (m.notes || '').toLowerCase();
      const isCardboard = name.includes('картон') || notes.includes('картон');
      const isHardcoverEndpaper = (name.includes('форзац') || notes.includes('форзац')) && !notes.includes('супер') && !name.includes('супер');
      const isCapital = name.includes('капитал') || notes.includes('капитал');
      const isRibbon = name.includes('хавчуурга') || notes.includes('хавчуурга');
      return !isCardboard && !isHardcoverEndpaper && !isCapital && !isRibbon;
    });

    const isBFormat = size.startsWith('B') || size.startsWith('В');
    const targetCoverName = isBFormat
      ? 'Мат цаас 157гр B1 (889x1194)'
      : 'Мат цаас 157гр A0 (889x1194)';
    const targetSize = isBFormat ? 'B1' : 'A0';
    const targetPrice = isBFormat ? 710 : 940;
    cleanMaterials.forEach((m: any, idx: number) => {
      if (m.is_cover || idx === 0) {
        setValue(`materials.${idx}.material_name`, targetCoverName);
        setValue(`materials.${idx}.size`, targetSize);
        setValue(`materials.${idx}.unit_cost`, targetPrice);
        setValue(`materials.${idx}.notes`, 'Хавтасны цаас (Матт 157гр)');
      }
    });

    const cardboardPrice = masterPrices.find(p => p.item_name.includes('Картон 2'))?.unit_cost || 6300;
    const endpaperPrice = masterPrices.find(p => p.item_name.includes('Мат цаас 200гр') || p.item_name.includes('200гр'))?.unit_cost || 1200;
    const capitalPrice = masterPrices.find(p => p.item_name.includes('капитал'))?.unit_cost || 0;
    const ribbonPrice = masterPrices.find(p => p.item_name.includes('Хавчуурга тууз'))?.unit_cost || 0;

    const cardboardPieces = totalQty * 2;
    const cardboardSheets = Math.ceil(cardboardPieces / cardboardDiv);
    const cardboardRow = {
      material_name: 'Картон 2 A0 (889x1194)',
      size: 'A0',
      print_size: '',
      press_sheet: '1',
      base_qty: cardboardPieces,
      extra_qty: 0,
      total_qty: cardboardPieces,
      divide_by: cardboardDiv,
      sheet_qty: cardboardSheets,
      unit_cost: cardboardPrice,
      notes: `Хатуу хавтасны картон (${cardboardDiv}ш гарна)`,
      is_cover: false
    };

    let endpaperRow: any;
    if (isPrintedEndpaper) {
      const endpaperTotal = (totalQty * endpaperPrinted.baseMultiplier) + endpaperPrinted.extra;
      const endpaperSheets = Math.ceil(endpaperTotal / endpaperPrinted.divBy);
      endpaperRow = {
        material_name: 'Мат цаас 200гр A0 (889x1194)',
        size: 'A0',
        print_size: endpaperPrinted.printSize,
        press_sheet: endpaperPrinted.pressSheet,
        base_qty: totalQty,
        extra_qty: endpaperPrinted.extra,
        total_qty: endpaperTotal,
        divide_by: endpaperPrinted.divBy,
        sheet_qty: endpaperSheets,
        unit_cost: endpaperPrice,
        notes: `Хэвлэлтэй форзац (200гр)`,
        is_cover: false
      };
    } else {
      const endpaperSheets = Math.ceil(totalQty / endpaperDiv);
      endpaperRow = {
        material_name: 'Мат цаас 200гр A0 (889x1194)',
        size: 'A0',
        print_size: '',
        press_sheet: '1',
        base_qty: totalQty,
        extra_qty: 0,
        total_qty: totalQty,
        divide_by: endpaperDiv,
        sheet_qty: endpaperSheets,
        unit_cost: endpaperPrice,
        notes: `Хэвлэлгүй форзац (${endpaperDiv}ш гарна)`,
        is_cover: false
      };
    }

    const headbandMeters = Math.ceil(totalQty / headbandDiv);
    const headbandRow = {
      material_name: 'Номын капитал (м)',
      size: '',
      print_size: '',
      press_sheet: '1',
      base_qty: totalQty,
      extra_qty: 0,
      total_qty: totalQty,
      divide_by: headbandDiv,
      sheet_qty: headbandMeters,
      unit_cost: capitalPrice,
      notes: `Капитал тууз (1м-ээр ${headbandDiv} ном)`,
      is_cover: false
    };

    const newMaterials = [...cleanMaterials, cardboardRow, endpaperRow, headbandRow];

    if (hasRibbon) {
      const ribbonMeters = Math.ceil(totalQty * ribbonLength);
      const ribbonRow = {
        material_name: 'Хавчуурга тууз (м)',
        size: '',
        print_size: '',
        press_sheet: '1',
        base_qty: totalQty,
        extra_qty: 0,
        total_qty: totalQty,
        divide_by: 1,
        sheet_qty: ribbonMeters,
        unit_cost: ribbonPrice,
        notes: `Хавчуурга тууз (${Math.round(ribbonLength * 100)}см)`,
        is_cover: false
      };
      newMaterials.push(ribbonRow);
    }

    setValue('materials', newMaterials);
    replaceMaterials(newMaterials);

    const existingOps = getValues('operations') || [];
    const existingIndex = existingOps.findIndex(o => o.operation_name?.includes('Хатуу хавтас'));
    const curCost = existingIndex >= 0 ? (Number(existingOps[existingIndex].unit_cost) || 0) : 0;
    if (existingIndex >= 0) {
      setValue(`operations.${existingIndex}.operation_name`, opName);
      setValue(`operations.${existingIndex}.qty`, totalQty);
      setValue(`operations.${existingIndex}.unit_cost`, curCost);
      setValue(`operations.${existingIndex}.is_pricing`, curCost > 0);
      setValue(`operations.${existingIndex}.notes`, `${size} хатуу хавтас угсрах, наах`);
    } else {
      const nextOps = [
        ...existingOps,
        {
          operation_name: opName,
          qty: totalQty,
          unit_cost: 0,
          notes: `${size} хатуу хавтас угсрах, наах`,
          is_pricing: false,
          production_stage: 'POST_PRESS'
        }
      ];
      setValue('operations', nextOps);
      replaceOps(nextOps);
    }
  };

  const handleAddSuperCoverAuxiliary = () => {
    const rawSize = getValues('size') || 'A5';
    let size = 'A5';
    if (rawSize.includes('A4')) size = 'A4';
    else if (rawSize.includes('B5')) size = 'B5';
    else if (rawSize.includes('B4')) size = 'B4';
    else if (rawSize.includes('A5')) size = 'A5';

    const totalQty = Number(getValues('total_qty')) || 0;
    const superSpecs = getSuperCoverSpecs(size);
    const coverDiv = superSpecs.coverDiv;
    const coverPrintSize = superSpecs.coverPrintSize;

    const existingMaterials = getValues('materials') || [];
    const cleanMaterials = existingMaterials.filter(m => {
      const name = (m.material_name || '').toLowerCase();
      const notes = (m.notes || '').toLowerCase();
      return !notes.includes('супер хавтас') && !name.includes('супер хавтас') && !notes.includes('супер');
    });

    const cover250Price = masterPrices.find(p => p.item_name.includes('250гр'))?.unit_cost || 1150;

    const coverTotal = totalQty + 100;
    const coverSheets = Math.ceil(coverTotal / coverDiv);
    const superCoverRow = {
      material_name: 'Мат цаас 250гр B1 (787x1092)',
      size: 'B1',
      print_size: coverPrintSize,
      press_sheet: '1',
      base_qty: totalQty,
      extra_qty: 100,
      total_qty: coverTotal,
      divide_by: coverDiv,
      sheet_qty: coverSheets,
      unit_cost: cover250Price,
      notes: `Супер хавтас 250гр (${coverPrintSize}, ${coverDiv} хуваалт)`,
      is_cover: false
    };

    const newMaterials = [...cleanMaterials, superCoverRow];
    setValue('materials', newMaterials);
    replaceMaterials(newMaterials);

    const existingOps = getValues('operations') || [];
    const existingIndex = existingOps.findIndex(o => o.operation_name?.includes('Супер хавтас'));
    const curCost = existingIndex >= 0 ? (Number(existingOps[existingIndex].unit_cost) || 0) : 0;
    if (existingIndex >= 0) {
      setValue(`operations.${existingIndex}.qty`, totalQty);
      setValue(`operations.${existingIndex}.unit_cost`, curCost);
      setValue(`operations.${existingIndex}.is_pricing`, curCost > 0);
    } else {
      const nextOps = [
        ...existingOps,
        {
          operation_name: 'Супер хавтас хийх',
          qty: totalQty,
          unit_cost: 0,
          notes: `${size} супер хавтас нугалах, өмсгөх`,
          is_pricing: false,
          production_stage: 'POST_PRESS'
        }
      ];
      setValue('operations', nextOps);
      replaceOps(nextOps);
    }
  };

  const isOpInCategory = (opName: string, categoryName: string) => {
    const cat = OP_CATEGORIES.find(c => c.name === categoryName);
    if (!cat) return false;
    const lowerName = opName.toLowerCase();
    if (categoryName === 'Бусад') {
      const isAnyOther = OP_CATEGORIES.some(c => c.name !== 'Бусад' && c.keywords.some(kw => lowerName.includes(kw)));
      return !isAnyOther;
    }
    return cat.keywords.some(kw => lowerName.includes(kw));
  };

  const addQuickOp = (op: any) => {
    let calcQty = op.formula && op.formula.expression ? evaluateOperationFormula(op.formula.expression) : 0;
    if (calcQty === 0) {
      calcQty = Number(getValues('total_qty')) || 1;
    }
    const matchingMp = masterPrices.find(p => p.item_name === op.item_name);
    appendOp({
      operation_name: op.item_name,
      qty: calcQty,
      unit_cost: 0,
      notes: op.item_name.startsWith('Бүрэлт') ? 'Бүрэлтийн хуулга' : '',
      is_manual: false,
      is_pricing: false,
      is_post_profit: op.is_post_profit !== undefined ? Boolean(op.is_post_profit) : Boolean(matchingMp?.is_post_profit),
      production_stage: op.production_stage || matchingMp?.production_stage || 'POST_PRESS'
    });
  };

  const CLICHE_TYPES = ['Алтлаг', 'Мөнгөлөг', 'Зэс', 'Монет', 'Бүтэн'] as const;

  const toggleCoating = (typeOrFullName: 'Матт' | 'Гялгар' | string) => {
    const currentMats = getValues('materials') || [];
    const currentOps = getValues('operations') || [];
    const existingCoatingIdx = currentMats.findIndex((m: any) => (m.material_name || '').includes('Бүрэлт'));
    const isSame = existingCoatingIdx >= 0 && (
      currentMats[existingCoatingIdx].material_name === typeOrFullName ||
      (typeOrFullName === 'Матт' && currentMats[existingCoatingIdx].material_name.includes('матт')) ||
      (typeOrFullName === 'Гялгар' && currentMats[existingCoatingIdx].material_name.includes('гялгар'))
    );

    if (isSame) {
      const nextMats = currentMats.filter((_, i) => i !== existingCoatingIdx);
      setValue('materials', nextMats);
      replaceMaterials(nextMats);

      const nextOps = currentOps.filter((o: any) => !(o.operation_name || '').includes('Бүрэлт'));
      setValue('operations', nextOps);
      replaceOps(nextOps);
      return;
    }

    const a7 = getA7Size();
    const bt = getValues('binding_type') || '';
    const totalQty = Number(getValues('total_qty')) || 0;

    const coverMat = currentMats.find((m: any) => m.is_cover);
    const mainMat = currentMats.find((m: any) => {
      const aux = getMaterialType(m.material_name, m.notes);
      return !aux.isNonPrinted && !aux.isAux && aux.type !== 'coating' && aux.type !== 'ctp';
    });

    const targetMat = coverMat || mainMat;
    const coatingPrintSize = targetMat?.print_size || (coverMat ? getDefaultPrintSize(formValues.category, a7, true, bt, coverRules) : getDefaultPrintSize(formValues.category, a7, false, bt, coverRules)) || 'A2';
    const targetPressSheet = targetMat?.press_sheet !== undefined && targetMat?.press_sheet !== '' ? String(targetMat?.press_sheet) : '1';
    const targetPressNum = Number(targetMat?.press_sheet) > 0 ? Number(targetMat?.press_sheet) : 1;
    const isBagCategory = formValues.category === 'Тор' || formValues.category === 'Цаасан тор' || (formValues.size && formValues.size.startsWith('Тор'));

    let width = getCoatingWidthFromPrintSize(coatingPrintSize);
    let fullMatName = '';
    let chosenWidth = width;

    if (typeOrFullName === 'Матт') {
      fullMatName = `Бүрэлт матт Хятад ${width}`;
    } else if (typeOrFullName === 'Гялгар') {
      fullMatName = `Бүрэлт гялгар Хятад ${width}`;
    } else {
      fullMatName = typeOrFullName;
      const parsed = parseMaterial(typeOrFullName);
      if (parsed.sizeName) chosenWidth = parsed.sizeName as any;
    }

    const coef = getCoatingCoefficient(chosenWidth || coatingPrintSize);
    const rawBase = Number(targetMat?.base_qty) > 0 ? Number(targetMat?.base_qty) : totalQty;
    const base = isBagCategory ? Math.round(rawBase * targetPressNum) : rawBase;
    const extra = calculateCoatingMakeready(base, currentOps, `${fullMatName} ${isBagCategory ? 'Торны' : 'Хавтасны'} бүрэлт (${coatingPrintSize})`);
    const tQty = base + extra;
    const sQty = Number((tQty * coef).toFixed(2));

    const coatingMatRow = {
      material_name: fullMatName,
      size: chosenWidth,
      print_size: coatingPrintSize,
      press_sheet: targetPressSheet,
      base_qty: base,
      extra_qty: extra,
      total_qty: tQty,
      divide_by: 1,
      sheet_qty: sQty,
      unit_cost: 1500,
      notes: `${isBagCategory ? 'Торны' : 'Хавтасны'} бүрэлт (${chosenWidth} хуулга, коэф: ${coef}, Х.хуудас: ${targetPressSheet})`,
      is_cover: false,
      is_manual_size: true as any
    };

    let nextMats: any[] = [];
    if (existingCoatingIdx >= 0) {
      nextMats = currentMats.map((m: any, idx: number) => idx === existingCoatingIdx ? coatingMatRow : m);
    } else {
      const nonCtp = currentMats.filter((m: any) => getMaterialType(m.material_name, m.notes).type !== 'ctp');
      const ctp = currentMats.filter((m: any) => getMaterialType(m.material_name, m.notes).type === 'ctp');
      nextMats = [...nonCtp, coatingMatRow, ...ctp];
    }
    setValue('materials', nextMats);
    replaceMaterials(nextMats);

    const opTypeName = fullMatName.includes('Илгэн')
      ? 'Бүрэлт (Илгэн)'
      : fullMatName.includes('эмбосс')
        ? (fullMatName.includes('гялгар') ? 'Бүрэлт (Гялгар эмбосс)' : 'Бүрэлт (Матт эмбосс)')
        : (fullMatName.includes('Гялгар') ? 'Бүрэлт (Гялгар)' : 'Бүрэлт (Матт)');

    const hasCoatingOp = currentOps.some((o: any) => (o.operation_name || '').includes('Бүрэлт'));
    let nextOps = currentOps;
    if (!hasCoatingOp) {
      nextOps = [
        ...currentOps,
        {
          operation_name: opTypeName,
          qty: tQty,
          unit_cost: 0,
          notes: 'Бүрэлтийн хуулга',
          is_manual: false,
          is_pricing: false,
          production_stage: 'POST_PRESS'
        }
      ];
    } else {
      nextOps = currentOps.map((o: any) => {
        if ((o.operation_name || '').includes('Бүрэлт')) {
          return { ...o, operation_name: opTypeName, qty: tQty };
        }
        return o;
      });
    }
    setValue('operations', nextOps);
    replaceOps(nextOps);
  };

  const toggleFinishingOp = (opName: string, defaultCost: number = 0) => {
    const currentOps = getValues('operations') || [];
    const existsIndex = currentOps.findIndex(o => o.operation_name === opName);
    let nextOps: any[] = [];
    if (existsIndex >= 0) {
      nextOps = currentOps.filter((_, i) => i !== existsIndex);
      setValue('operations', nextOps);
      replaceOps(nextOps);
    } else {
      const mp = masterPrices.find(p => p.item_name === opName);
      let calcQty = Number(getValues('total_qty')) || 0;
      if (mp && mp.formula && mp.formula.expression) {
        calcQty = evaluateOperationFormula(mp.formula.expression);
      }
      nextOps = [
        ...currentOps,
        {
          operation_name: opName,
          qty: calcQty,
          unit_cost: 0,
          notes: '',
          is_manual: false,
          is_pricing: false,
          production_stage: mp?.production_stage || 'POST_PRESS'
        }
      ];
      setValue('operations', nextOps);
      replaceOps(nextOps);
    }

    // Auto-update coating rows when finishing ops toggle
    const currentMats = getValues('materials') || [];
    currentMats.forEach((m: any, idx: number) => {
      if ((m.material_name || '').includes('Бүрэлт')) {
        const base = Number(m.base_qty) > 0 ? Number(m.base_qty) : (Number(getValues('total_qty')) || 0);
        const newExtra = calculateCoatingMakeready(base, nextOps, m.notes);
        setValue(`materials.${idx}.extra_qty`, newExtra);
        setValue(`materials.${idx}.is_manual_extra`, false as any);
        const tQty = base + newExtra;
        setValue(`materials.${idx}.total_qty`, tQty);
        const m3 = m.print_size || 'A3';
        let coef = 0.004;
        if (m3 === 'A2') coef = 0.006;
        else if (m3 === 'B2') coef = 0.007;
        setValue(`materials.${idx}.sheet_qty`, Number((tQty * coef).toFixed(2)));
      }
    });
  };

  const toggleAllCliche = () => {
    const currentOps = getValues('operations') || [];
    const hasAnyCliche = currentOps.some(o => o.operation_name?.startsWith('Клише ('));
    if (hasAnyCliche) {
      const nextOps = currentOps.filter(o => !o.operation_name?.startsWith('Клише ('));
      setValue('operations', nextOps);
      replaceOps(nextOps);
    } else {
      toggleFinishingOp('Клише (Алтлаг)');
    }
  };

  const isHardcoverCalculated = useMemo(() => {
    const mats = formValues.materials || [];
    const hasCardboard = mats.some(m => {
      const name = (m.material_name || '').toLowerCase();
      const notes = (m.notes || '').toLowerCase();
      return name.includes('картон') || notes.includes('картон');
    });
    const hasEndpaper = mats.some(m => {
      const name = (m.material_name || '').toLowerCase();
      const notes = (m.notes || '').toLowerCase();
      return (name.includes('форзац') || notes.includes('форзац')) && !notes.includes('супер') && !name.includes('супер');
    });
    return hasCardboard && hasEndpaper;
  }, [formValues.materials]);

  const isSuperCoverCalculated = useMemo(() => {
    const mats = formValues.materials || [];
    return mats.some(m => {
      const name = (m.material_name || '').toLowerCase();
      const notes = (m.notes || '').toLowerCase();
      return notes.includes('супер хавтас') || name.includes('супер хавтас');
    });
  }, [formValues.materials]);

  useEffect(() => {
    if (isApplyingTemplateRef.current) return;

    const ops = getValues('operations') || [];
    if (ops.length === 0 && !formValues.category) return;

    const formulaEvaluatedOps = ops.map((op: any) => {
      if (!op.operation_name) return op;
      if (op.is_manual) return op; // Гараар оруулсан бол тоог өөрчлөхгүй

      const mp = masterPrices.find(p => p.item_name === op.operation_name);
      if (mp && mp.formula && mp.formula.expression) {
        const newQty = evaluateOperationFormula(mp.formula.expression);
        if (newQty !== Number(op.qty)) {
          return { ...op, qty: newQty };
        }
      } else if (op.operation_name.startsWith('Лак (') || op.operation_name === 'Эмбосс' || op.operation_name.startsWith('Клише (')) {
        const newQty = Number(formValues.total_qty) || 0;
        if (newQty !== Number(op.qty)) {
          return { ...op, qty: newQty };
        }
      }
      return op;
    });

    const fullySynced = syncStandardProductionOperations(formulaEvaluatedOps, {
      category: formValues.category,
      binding_type: formValues.binding_type,
      total_qty: Number(formValues.total_qty) || 0,
      total_pages: Number(formValues.total_pages) || 0,
      cover_color: formValues.cover_color,
      inner_color: formValues.inner_color,
      materials: formValues.materials,
      size: formValues.size
    });

    const areOpsEqual = (a: any[], b: any[]) => {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        const oA = a[i];
        const oB = b[i];
        if (oA.operation_name !== oB.operation_name) return false;
        if (Number(oA.qty) !== Number(oB.qty)) return false;
        if (Number(oA.unit_cost) !== Number(oB.unit_cost)) return false;
        if (!!oA.is_pricing !== !!oB.is_pricing) return false;
        if (!!oA.is_manual !== !!oB.is_manual) return false;
        if ((oA.production_stage || '') !== (oB.production_stage || '')) return false;
        if ((oA.notes || '') !== (oB.notes || '')) return false;
      }
      return true;
    };

    if (!areOpsEqual(ops, fullySynced)) {
      setValue('operations', fullySynced);
      replaceOps(fullySynced);
    }
  }, [
    formValues.materials,
    formValues.total_qty,
    formValues.total_pages,
    formValues.cover_color,
    formValues.inner_color,
    formValues.category,
    formValues.binding_type,
    formValues.size,
    masterPrices,
    setValue
  ]);

  useEffect(() => {
    const cat = formValues.category;
    const isBag = cat === 'Тор' || cat === 'Цаасан тор';
    const isBrochure = cat === 'Брошур';
    const isCarbonless = cat === 'Хортой маягт';

    const a6 = Number(formValues.total_qty) || 0;
    const currentA7Size = formValues.size === 'Custom' ? `${formValues.custom_width || 0}x${formValues.custom_height || 0}` : (formValues.size || (isCarbonless ? 'A5' : (cat === 'Брошур' ? 'A4' : 'A5')));
    const a7 = currentA7Size;
    const mats = getValues('materials') || [];

    if (isBag && (!formValues.size || !formValues.size.startsWith('Тор'))) {
      const fw = (bagDims.width + bagDims.gusset) * 2;
      const fh = bagDims.height + bagDims.topFold + bagDims.bottomFold;
      setValue('size', `Тор ${bagDims.width}х${bagDims.height}х${bagDims.gusset} (Дэлгээс: ${fw}х${fh}см)`);
    }

    mats.forEach((m: any, index: number) => {
      const matName = m.material_name || '';
      if (!matName.trim()) return;

      const aux = getMaterialType(matName, m.notes);
      if (aux.type === 'ctp') return;

      // Special logic for Бүрэлт
      if (matName.includes('Бүрэлт')) {
        const coverMat = mats.find((row: any) => row.is_cover);
        const mainMat = mats.find((row: any) => {
          const a = getMaterialType(row.material_name, row.notes);
          return !a.isNonPrinted && !a.isAux && a.type !== 'coating' && a.type !== 'ctp';
        });
        const targetMat = coverMat || mainMat;
        const targetPrintSize = targetMat?.print_size || (coverMat ? getDefaultPrintSize(formValues.category, a7, true, formValues.binding_type, coverRules) : getDefaultPrintSize(formValues.category, a7, false, formValues.binding_type, coverRules)) || 'A2';
        if (m.print_size !== targetPrintSize) {
          setValue(`materials.${index}.print_size`, targetPrintSize);
        }

        const targetPressSheet = targetMat?.press_sheet !== undefined && targetMat?.press_sheet !== '' ? String(targetMat?.press_sheet) : '1';
        const targetPressNum = Number(targetMat?.press_sheet) > 0 ? Number(targetMat?.press_sheet) : 1;
        const isBagCategory = formValues.category === 'Тор' || formValues.category === 'Цаасан тор' || (formValues.size && formValues.size.startsWith('Тор'));
        if (String(m.press_sheet || '') !== targetPressSheet) {
          setValue(`materials.${index}.press_sheet`, targetPressSheet);
        }
        if (Number(m.divide_by) !== 1) {
          setValue(`materials.${index}.divide_by`, 1);
        }

        const curWidth = m.size || getCoatingWidthFromPrintSize(targetPrintSize);
        if (!m.size) {
          setValue(`materials.${index}.size`, curWidth);
        }
        const coef = getCoatingCoefficient(curWidth || targetPrintSize);

        const rawBase = targetMat && Number(targetMat.base_qty) > 0 ? Number(targetMat.base_qty) : a6;
        const expectedBase = isBagCategory ? Math.round(rawBase * targetPressNum) : rawBase;
        const base = m.is_manual_base && Number(m.base_qty) > 0 ? Number(m.base_qty) : (expectedBase > 0 ? expectedBase : a6);
        const currentOps = formValues.operations || [];
        let extra = Number(m.extra_qty);
        if (isNaN(extra) || extra < 0 || !m.is_manual_extra) {
          extra = calculateCoatingMakeready(base, currentOps, `${m.material_name || ''} ${m.notes || ''}`);
          if (Number(m.extra_qty) !== extra) setValue(`materials.${index}.extra_qty`, extra);
        }
        const tQty = base + extra;

        if (Number(m.total_qty) !== tQty) setValue(`materials.${index}.total_qty`, tQty);
        const sQty = Number((tQty * coef).toFixed(2));
        if (Number(m.sheet_qty) !== sQty) setValue(`materials.${index}.sheet_qty`, sQty);
        if (Number(m.base_qty) !== base) setValue(`materials.${index}.base_qty`, base);
        return;
      }

      // Special logic for Оосор
      if (matName.includes('Оосор')) {
        const sQty = a6 * 2;
        if (Number(m.sheet_qty) !== sQty) setValue(`materials.${index}.sheet_qty`, sQty);
        if (Number(m.total_qty) !== sQty) setValue(`materials.${index}.total_qty`, sQty);
        if (Number(m.base_qty) !== sQty) setValue(`materials.${index}.base_qty`, sQty);
        if (Number(m.divide_by) !== 1) setValue(`materials.${index}.divide_by`, 1);
        return;
      }

      if (aux.isAux || aux.isNonPrinted) return;

      const isCover = isCoverMaterial(m);
      if (isCover && !isBrochure && !isCarbonless) {
        const bt = formValues.binding_type || 'Наалттай';
        const coverLogic = getCoverLogic(a7, bt, coverRules);
        if (coverLogic) {
          const m4 = String(coverLogic.pressSheet);
          const divBy = coverLogic.divideBy;
          const printSize = coverLogic.printSize || 'A2';

          if (String(m.press_sheet) !== m4) setValue(`materials.${index}.press_sheet`, m4);
          if (Number(m.divide_by) !== divBy) setValue(`materials.${index}.divide_by`, divBy);
          if (m.print_size !== printSize) setValue(`materials.${index}.print_size`, printSize);

          const base = Number(m.base_qty) > 0 ? Number(m.base_qty) : a6;
          if (Number(m.base_qty) !== base) setValue(`materials.${index}.base_qty`, base);

          const extra = calculateMakeready(base, { category: formValues.category, isCover: true, color: formValues.cover_color });
          if (Number(m.extra_qty) !== extra && !m.is_manual_extra) setValue(`materials.${index}.extra_qty`, extra);

          const curExtra = (m.is_manual_extra && Number(m.extra_qty) >= 0) ? Number(m.extra_qty) : extra;
          const divs = calculatePaperDivision(printSize, a7) || 1;
          const setups = calculateSetups(coverLogic.pressSheet, divs);
          const total = (base * coverLogic.pressSheet) + (curExtra * setups);
          if (Number(m.total_qty) !== total) setValue(`materials.${index}.total_qty`, total);

          const sQty = Math.ceil(total / divBy);
          if (Number(m.sheet_qty) !== sQty) setValue(`materials.${index}.sheet_qty`, sQty);
          if (!m.is_cover) setValue(`materials.${index}.is_cover`, true);
          return;
        }
      }

      if (isBag || isBrochure || isCarbonless) {
        const defPs = isBag ? 'B2' : (a7.startsWith('B') ? 'B2' : 'A2');
        const m3 = m.print_size || defPs;
        let div = 1;
        let m5 = a6;
        if (isBag) {
          div = 1;
          m5 = a6;
          if (!m.print_size) setValue(`materials.${index}.print_size`, 'B2');
        } else {
          div = calculatePaperDivision(m3, a7) || 1;
          m5 = Math.ceil(a6 / div);
          if (!m.print_size) setValue(`materials.${index}.print_size`, m3);
        }
        // For bag, preserve user's manual press_sheet if set, otherwise default to '1'
        const currentPressSheet = Number(m.press_sheet) > 0 ? Number(m.press_sheet) : 1;
        const m4 = isBag ? String(currentPressSheet) : '1';

        if (String(m.press_sheet || '') !== m4 && !isBag) setValue(`materials.${index}.press_sheet`, m4);
        else if (isBag && (!m.press_sheet || m.press_sheet === '')) setValue(`materials.${index}.press_sheet`, '1');

        if (Number(m.base_qty) !== m5) setValue(`materials.${index}.base_qty`, m5);

        const extra = calculateMakeready(m5, { category: formValues.category, isCover: false, color: formValues.cover_color });
        if (Number(m.extra_qty) !== extra && !m.is_manual_extra) setValue(`materials.${index}.extra_qty`, extra);
        const curExtra = (m.is_manual_extra && Number(m.extra_qty) >= 0) ? Number(m.extra_qty) : extra;

        const pressNum = isBag ? currentPressSheet : 1;
        const setups = isBag ? calculateSetups(pressNum, div) : calculateSetups(1, div);
        const total = (m5 * pressNum) + (curExtra * setups);
        if (Number(m.total_qty) !== total) setValue(`materials.${index}.total_qty`, total);

        const rawDiv = isBag
          ? (Number(m.divide_by) || 2)
          : (calculatePaperDivision(m.size || 'A0', m3) || 4);
        if (Number(m.divide_by) !== rawDiv) setValue(`materials.${index}.divide_by`, rawDiv);
        const sQty = Math.ceil(total / rawDiv);
        if (Number(m.sheet_qty) !== sQty) setValue(`materials.${index}.sheet_qty`, sQty);
        return;
      }

      // Single-sheet products (Постер, Бланк, Флаер, Стикер, Шошго, Урилга, Билет, etc.)
      const catConfig = productCategories.find((c: any) => c.name === cat);
      const isSingleSheetProduct = !isCover && (!catConfig || (!catConfig.has_cover && !catConfig.has_pages));
      if (isSingleSheetProduct) {
        const m3 = m.print_size || getDefaultPrintSize(cat, a7, false, formValues.binding_type, coverRules) || 'A2';
        if (!m.print_size) setValue(`materials.${index}.print_size`, m3);

        const currentPressSheet = (Number(m.press_sheet) > 0 && !isNaN(Number(m.press_sheet))) ? Number(m.press_sheet) : 1;
        if (String(m.press_sheet || '') !== String(currentPressSheet)) {
          setValue(`materials.${index}.press_sheet`, String(currentPressSheet));
        }

        const div = calculatePaperDivision(m3, a7) || 1;
        const m5 = (cat === 'Флаер') ? Math.ceil(a6 / div) : a6;
        if (Number(m.base_qty) !== m5) setValue(`materials.${index}.base_qty`, m5);

        const extra = calculateMakeready(m5, { category: cat, isCover: false, color: formValues.cover_color });
        if (Number(m.extra_qty) !== extra && !m.is_manual_extra) setValue(`materials.${index}.extra_qty`, extra);
        const curExtra = (m.is_manual_extra && Number(m.extra_qty) >= 0) ? Number(m.extra_qty) : extra;

        const setups = calculateSetups(currentPressSheet, div);
        const total = (m5 * currentPressSheet) + (curExtra * setups);
        if (Number(m.total_qty) !== total) setValue(`materials.${index}.total_qty`, total);

        const rawDiv = calculatePaperDivision(m.size || 'A0', m3) || 4;
        if (Number(m.divide_by) !== rawDiv) setValue(`materials.${index}.divide_by`, rawDiv);
        const sQty = Math.ceil(total / rawDiv);
        if (Number(m.sheet_qty) !== sQty) setValue(`materials.${index}.sheet_qty`, sQty);
      }
    });
  }, [formValues.category, formValues.total_qty, formValues.size, formValues.binding_type, formValues.materials, formValues.operations, coverRules, bagDims, productCategories, setValue, getValues]);

  const [submitType, setSubmitType] = useState<string>('');
  const [showOperationsModal, setShowOperationsModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const onSubmit = (data: OrderFormValues) => {
    // Calculator mode default values for required fields
    if (submitType === 'Үнийн санал') {
      if (!data.customer_name) data.customer_name = 'Үнийн санал (Хадгалсан)';
      if (!data.product_name) data.product_name = 'Үнийн санал - бүтээгдэхүүн';
    } else {
      if (!data.customer_name?.trim() || !data.product_name?.trim()) {
        alert("Захиалга үүсгэхийн тулд 'Захиалагчийн нэр' болон 'Бүтээгдэхүүний нэр'-ийг заавал оруулна уу!");
        return;
      }
    }

    let targetStatus = initialData?.current_status || 'Санхүү хүлээгдэж буй';
    if (submitType === 'Үнийн санал') {
      targetStatus = 'Үнийн санал';
    } else if (submitType === 'Шинэ захиалга') {
      targetStatus = 'Санхүү хүлээгдэж буй';
    }

    const cleanMaterials = (data.materials || []).filter(m => m.material_name && m.material_name.trim() !== '');
    const cleanOperations = (data.operations || []).filter(o => o.operation_name && o.operation_name.trim() !== '');

    const payload = {
      ...data,
      materials: cleanMaterials,
      operations: cleanOperations,
      ...prices,
      final_price: prices?.finalPrice || 0,
      current_status: targetStatus
    };
    const method = isEdit ? 'PUT' : 'POST';
    const url = isEdit ? `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/orders/${orderId}` : `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/orders`;

    setIsSubmitting(true);
    fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(resData => {
        setIsSubmitting(false);
        if (resData.error) {
          alert('Алдаа гарлаа: ' + resData.error + (resData.details ? '\nДэлгэрэнгүй: ' + resData.details : ''));
        } else {
          setIsSuccess(true);
          setTimeout(() => {
            alert(isEdit ? 'Захиалга амжилттай шинэчлэгдлээ!' : 'Захиалга амжилттай үүслээ!');
            router.push('/sales/orders');
          }, 300);
        }
      })
      .catch((e) => {
        setIsSubmitting(false);
        console.error(e);
      });
  };

  return (
    <div className="erp-shell">

      <div className="erp-main">

        <form onSubmit={handleSubmit(onSubmit)} onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
            e.preventDefault();
          }
        }}>

          {/* 3-Column Layout: Customer Sidebar + Product & Calc Column + Price Summary Rail */}
          <div className="erp-three-col-layout">

            {/* 1. Left Sidebar: Customer Information Panel */}
            <div className="erp-customer-panel">
              <div className="erp-card erp-card--blue" id="sec1">
                <div className="erp-card-head" style={{ cursor: 'default' }}>
                  <div className="erp-left" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div className="step-badge">1</div>
                    <div>
                      <h2 style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="section-icon">🤝</span>
                        <span>1. Харилцагчийн мэдээлэл</span>
                      </h2>
                      <div className="sub" style={{ fontSize: '11px', color: '#64748b' }}>Захиалагч & Бүртгэл</div>
                    </div>
                  </div>
                </div>

                <div className="erp-card-body" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="erp-field">
                    <label>Захиалагчийн нэр {isQuoteMode ? <span style={{ fontWeight: 'normal', fontSize: '11px', color: '#64748b' }}>(сонголттой)</span> : <span style={{ color: 'red' }}>*</span>}</label>
                    <Controller
                      name="customer_name"
                      control={control}
                      render={({ field }) => (
                        <CreatableSelect
                          {...field}
                          options={customers.map(c => ({ value: c.name, label: c.name, customer: c }))}
                          onChange={(selected: any) => {
                            field.onChange(selected ? selected.value : '');
                            if (selected && selected.customer) {
                              setValue('phone', selected.customer.phone || '');
                              if (selected.customer.company_name) setValue('company_name', selected.customer.company_name);
                              if (selected.customer.company_registry) setValue('company_registry', selected.customer.company_registry);
                              if (selected.customer.discount_margin) {
                                const dm = Number(selected.customer.discount_margin);
                                const mult = dm > 100 ? dm / 100 : (dm > 10 ? 2.3 : dm);
                                setValue('profit_margin', mult);
                              }
                            }
                          }}
                          value={field.value ? { value: field.value, label: field.value } : null}
                          placeholder="Хайх эсвэл шинээр..."
                          isClearable
                          menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                          menuPosition="fixed"
                          classNamePrefix="react-select"
                          styles={compactSelectStyles}
                        />
                      )}
                    />
                  </div>

                  <div className="erp-field">
                    <label title="[A2]">Утасны дугаар</label>
                    <input {...register("phone")} placeholder="9911..." />
                  </div>

                  <div className="erp-grid erp-grid-2" style={{ gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <div className="erp-field">
                      <label>Байгууллагын нэр</label>
                      <input {...register("company_name")} placeholder="Компани..." />
                    </div>
                    <div className="erp-field">
                      <label>Регистр</label>
                      <input {...register("company_registry")} placeholder="РД..." />
                    </div>
                  </div>

                  <div className="erp-grid erp-grid-2" style={{ gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <div className="erp-field">
                      <label>Захиалгын төрөл</label>
                      <select
                        {...register("order_type")}
                        value={formValues.order_type || 'STANDARD'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setValue("order_type", val);
                          if (val === 'BARTER') {
                            setValue('payment_method_1', 'Бартер');
                            setValue('payment_percent_1', 100);
                            setValue('payment_percent_2', 0);
                          } else if (val === 'DONATION') {
                            setValue('payment_method_1', 'Хандив');
                            setValue('payment_percent_1', 100);
                            setValue('payment_percent_2', 0);
                          } else if (val === 'STANDARD') {
                            if (formValues.payment_method_1 === 'Бартер' || formValues.payment_method_1 === 'Хандив') {
                              setValue('payment_method_1', 'Дансаар');
                              setValue('payment_percent_1', 50);
                              setValue('payment_percent_2', 50);
                            }
                          }
                        }}
                      >
                        <option value="STANDARD">Стандарт</option>
                        <option value="BARTER">Бартер</option>
                        <option value="DONATION">Хандив</option>
                        <option value="INTERNAL">Дотоод</option>
                      </select>
                    </div>
                    <div className="erp-field">
                      <label>Эх үүсвэр</label>
                      <select {...register("lead_source")} defaultValue="Шууд харилцагч">
                        <option value="Шууд харилцагч">Шууд</option>
                        <option value="Сошиал медиа">Сошиал</option>
                        <option value="Утсаар">Утсаар</option>
                        <option value="Имэйлээр">Имэйл</option>
                        <option value="Гэрээт байгууллага">Гэрээт</option>
                        <option value="Хуучин харилцагч">Хуучин</option>
                        <option value="Танил">Танил</option>
                      </select>
                    </div>
                  </div>

                  <div className="erp-field">
                    <label>Хүлээлгэн өгөх огноо</label>
                    <input type="date" {...register("deadline")} />
                  </div>

                  <div className="erp-field">
                    <label>Хаяг / Тэмдэглэл</label>
                    <textarea {...register("notes")} placeholder="Хаяг, хүргэлтийн санамж..." style={{ minHeight: '44px', fontSize: '12px' }} />
                  </div>

                  <div className="toggle-row" style={{ marginTop: '2px', padding: '5px 8px' }}>
                    <span className="t" style={{ fontSize: '11.8px' }}>⚡ Яаралтай захиалга</span>
                    <label className="switch">
                      <input type="checkbox" {...register("is_urgent")} />
                      <span className="track"></span>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Center Column: Product & Calculation Workspace */}
            <div className="erp-calc-col">

              {/* Quick Section Navigation Ribbon */}
              <SectionNavRibbon />

              {/* Compact Presets & Templates Bar directly atop the calculation form */}
              <div className="compact-presets-bar">
                <div className="compact-presets-chips">
                  {/* 1. Main Button: Opens Interactive Catalog Modal */}
                  <button
                    type="button"
                    className="template-catalog-trigger-btn"
                    onClick={() => setIsTemplateModalOpen(true)}
                    title="Бүх бэлэн бүтээгдэхүүний загварыг ангилал, хайлттай дэлгэрэнгүй харах"
                  >
                    ⚡ Бэлэн загварын каталог ({templates.length || '16'})
                  </button>

                  {/* 2. Top Quick Preset Chips */}
                  {[
                    {
                      key: 'color_book_b5',
                      label: '📖 Ном өнгөт (B5 160н)',
                      finder: (t: any) => (t.template_name?.includes('өнгөт') && t.size === 'B5') || t.template_name?.includes('Ном өнгөт B5')
                    },
                    {
                      key: 'black_book_b5',
                      label: '📖 Ном хар (B5 160н)',
                      finder: (t: any) => t.template_name?.includes('Ном хар B5') || (t.category === 'Ном хар' && t.size === 'B5' && t.binding_type === 'Наалттай')
                    },
                    {
                      key: 'hard_book',
                      label: '📖 Хатуу хавтас (A5)',
                      finder: (t: any) => t.template_name?.includes('Ном') && (t.template_name?.includes('Хатуу хавтас') || t.binding_type === 'Хатуу хавтастай')
                    },
                    {
                      key: 'calendar_desk',
                      label: '🗓️ Календар (240x160)',
                      finder: (t: any) => t.template_name?.includes('240х160') || t.template_name?.includes('240x160') || (t.category?.includes('Календар') && t.size?.includes('240'))
                    },
                    {
                      key: 'paper_bag',
                      label: '🛍️ Цаасан тор (B2)',
                      finder: (t: any) => t.category === 'Тор' || t.template_name?.includes('Тор')
                    },
                    {
                      key: 'business_card',
                      label: '💳 Нэрийн хуудас (2000ш)',
                      finder: (t: any) => (t.template_name?.includes('Нэрийн хуудас') && !t.template_name?.includes('Түргэн')) || (t.template_name?.includes('2000ш') && t.template_name?.includes('хуудас'))
                    },
                    {
                      key: 'carbonless_form',
                      label: '📑 Хортой маягт (A5)',
                      finder: (t: any) => t.category === 'Хортой маягт' || t.template_name?.includes('Хортой маягт')
                    },
                    {
                      key: 'konica_quick',
                      label: '🖨️ Түргэн хэвлэл (Konica)',
                      finder: (t: any) => t.category === 'Түргэн хэвлэл' || t.category === 'Түргэн хэвлэл Konica' || t.template_name?.startsWith('Түргэн хэвлэл')
                    }
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="preset-chip-btn"
                      onClick={() => {
                        const matched = templates.find(item.finder);
                        if (matched) {
                          applyFullTemplate(matched);
                        }
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* 3. Searchable Select Dropdown */}
                <div style={{ width: '220px', flex: 'none' }}>
                  {(() => {
                    const groupedOptions = Object.values(templates.reduce((acc: any, t: any) => {
                      const cat = t.category || 'Бусад';
                      if (!acc[cat]) acc[cat] = { label: `📦 ${cat}`, options: [] };
                      acc[cat].options.push({ value: t.id, label: t.template_name, template: t });
                      return acc;
                    }, {} as Record<string, any>));

                    return (
                      <Select
                        options={groupedOptions}
                        onChange={(selected: any) => {
                          if (selected && selected.template) {
                            applyFullTemplate(selected.template);
                          }
                        }}
                        placeholder="🔍 Загвар хайх..."
                        isClearable
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                        menuPosition="fixed"
                        classNamePrefix="react-select"
                        styles={compactSelectStyles}
                      />
                    );
                  })()}
                </div>
              </div>

              {/* Template Catalog Modal */}
              <TemplateCatalogModal
                isOpen={isTemplateModalOpen}
                onClose={() => setIsTemplateModalOpen(false)}
                templates={templates}
                onSelectTemplate={applyFullTemplate}
              />

              {/* 2. Захиалгын мэдээлэл */}
              <SectionCard id="sec2" step="2" title="2. Захиалгын мэдээлэл" theme="purple" icon="📋">

                <div className="erp-grid erp-grid-5">
                  <div className="erp-field"><label>Бүтээгдэхүүний нэр {isQuoteMode ? <span style={{ fontWeight: 'normal', fontSize: '0.85rem', color: '#64748b' }}>(Захиалга үүсгэхэд заавал)</span> : <span style={{ color: 'red' }}>*</span>}</label><input {...register("product_name")} /></div>
                  <div className="erp-field">
                    <label>Бүтээгдэхүүний ангилал</label>
                    <Controller
                      name="category"
                      control={control}
                      render={({ field }) => {
                        const flatCategories = categoryOptions.flatMap((g: any) => g.options || [g]);
                        const selectedOption = field.value
                          ? (flatCategories.find((o: any) => o.value === field.value) || { value: field.value, label: field.value })
                          : null;
                        return (
                          <CreatableSelect
                            {...field}
                            options={categoryOptions}
                            formatGroupLabel={(data: any) => (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontWeight: 700, color: '#334155', fontSize: '0.8rem', padding: '2px 0' }}>
                                <span>{data.label}</span>
                                <span style={{ background: '#e2e8f0', borderRadius: '10px', padding: '1px 6px', fontSize: '0.7rem', color: '#64748b' }}>
                                  {data.options?.length || 0}
                                </span>
                              </div>
                            )}
                            onChange={(selected: any) => {
                              const val = selected ? selected.value : '';
                              field.onChange(val);
                              setValue('category', val);
                              const selectedCatConfig = productCategories.find(c => c.name === val);
                              const curBt = getValues('binding_type');
                              if (val === 'Сэтгүүл' || val === 'Танилцуулга' || val === 'Дэвтэр' || val === 'Брошур') {
                                setValue('binding_type', 'Үдээстэй');
                              } else if (val === 'Календар') {
                                setValue('binding_type', 'Спираль');
                              } else if (val === 'Ном хар' || val === 'Ном өнгөт') {
                                setValue('binding_type', 'Наалттай');
                              } else if (selectedCatConfig?.has_cover && (!curBt || curBt.trim() === '')) {
                                setValue('binding_type', 'Наалттай');
                              }

                              const curPages = Number(getValues('total_pages')) || 0;
                              if (curPages === 0) {
                                if (val === 'Сэтгүүл') setValue('total_pages', 28);
                                else if (val === 'Дэвтэр') setValue('total_pages', 44);
                                else if (val === 'Сонин') setValue('total_pages', 8);
                                else if (val === 'Танилцуулга' || val === 'Брошур') setValue('total_pages', 4);
                                else if (val === 'Календар') setValue('total_pages', 26);
                                else if (val === 'Ном өнгөт') setValue('total_pages', 96);
                                else if (val === 'Ном хар') setValue('total_pages', 160);
                              }

                              const colors = getDefaultColorsForCategory(val);
                              if (!getValues('cover_color') && colors.coverColor) {
                                setValue('cover_color', colors.coverColor);
                              }
                              if (!getValues('inner_color') && colors.innerColor) {
                                setValue('inner_color', colors.innerColor);
                              }
                              if (!getValues('size')) {
                                setValue('size', getDefaultSizeForCategory(val));
                              }

                              if (val === 'Түргэн хэвлэл' || val === 'Түргэн хэвлэл Konica') {
                                const currentSize = getValues('size') || 'А3 (8 гарах)';
                                let qPrintSize = 'А3 (8 гарах)';
                                let qDivBy = 8;
                                const sLower = currentSize.toLowerCase();
                                if (sLower.includes('6')) {
                                  qPrintSize = 'А3 (6 гарах)';
                                  qDivBy = 6;
                                } else if (sLower.includes('480') || sLower.includes('320') || sLower.includes('5')) {
                                  qPrintSize = '480х320 (А0-оос 5 гарна)';
                                  qDivBy = 5;
                                } else if (sLower.includes('a4') || sLower.includes('а4')) {
                                  qPrintSize = 'А4';
                                  qDivBy = 16;
                                }
                                setValue('size', qPrintSize);
                                const totalQ = Number(getValues('total_qty')) || 0;
                                const materials = getValues('materials') || [];
                                materials.forEach((m: any, index: number) => {
                                  setValue(`materials.${index}.print_size`, qPrintSize);
                                  setValue(`materials.${index}.divide_by`, qDivBy);
                                  setValue(`materials.${index}.press_sheet`, '1');
                                  setValue(`materials.${index}.base_qty`, totalQ);
                                  setValue(`materials.${index}.extra_qty`, 0);
                                  setValue(`materials.${index}.total_qty`, totalQ);
                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQ / qDivBy));
                                });
                              }

                              if (val === 'Нэрийн хуудас') {
                                setValue('size', '90x50');
                                const totalQ = Number(getValues('total_qty')) || 0;
                                const pDiv = 40;
                                const base = Math.ceil(totalQ / pDiv);
                                const extra = calculateMakeready(base, { category: val, color: '4+0' });
                                const materials = getValues('materials') || [];
                                materials.forEach((m: any, index: number) => {
                                  const aux = getMaterialType(m.material_name, m.notes);
                                  if (aux.type === 'ctp') return;
                                  if (aux.type === 'coating') {
                                    setValue(`materials.${index}.print_size`, 'A2');
                                    setValue(`materials.${index}.divide_by`, 4);
                                    setValue(`materials.${index}.press_sheet`, '1');
                                    setValue(`materials.${index}.base_qty`, base);
                                    setValue(`materials.${index}.extra_qty`, 20);
                                    setValue(`materials.${index}.total_qty`, base + 20);
                                    setValue(`materials.${index}.sheet_qty`, Number(((base + 20) * 0.006).toFixed(2)));
                                    return;
                                  }
                                  setValue(`materials.${index}.print_size`, 'A2');
                                  setValue(`materials.${index}.divide_by`, 4);
                                  setValue(`materials.${index}.press_sheet`, '1');
                                  setValue(`materials.${index}.base_qty`, base);
                                  setValue(`materials.${index}.extra_qty`, extra);
                                  setValue(`materials.${index}.total_qty`, base + extra);
                                  setValue(`materials.${index}.sheet_qty`, Math.ceil((base + extra) / 4));
                                });
                              }
                            }}
                            value={selectedOption}
                            placeholder="Бүтээгдэхүүний ангилал сонгох эсвэл шинээр бичих..."
                            isClearable
                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                            menuPosition="fixed"
                            classNamePrefix="react-select"
                            styles={compactSelectStyles}
                          />
                        );
                      }}
                    />
                  </div>
                  <div className="erp-field">
                    <label title="[A6]">Хэвлэгдэх тоо нийт</label>
                    <input type="number" {...register("total_qty", {
                      onChange: (e) => {
                        const a6 = Number(e.target.value) || 0;
                        const oldA6 = Number(getValues('total_qty')) || 0;
                        const materials = getValues('materials') || [];
                        if (a6 === 0) {
                          materials.forEach((m, index) => {
                            setValue(`materials.${index}.base_qty`, 0);
                            setValue(`materials.${index}.extra_qty`, 0);
                            setValue(`materials.${index}.total_qty`, 0);
                            setValue(`materials.${index}.sheet_qty`, 0);
                          });
                          return;
                        }
                        materials.forEach((m, index) => {
                          if (!m.material_name || !m.material_name.trim()) return;
                          const aux = getMaterialType(m.material_name, m.notes);
                          if (aux.type === 'ctp') return;

                          const currentBase = Number(m.base_qty) || 0;
                          const cat = getValues('category');
                          const isQuickPrint = cat === 'Түргэн хэвлэл' || cat === 'Түргэн хэвлэл Konica';
                          if (isQuickPrint) {
                            setValue(`materials.${index}.base_qty`, a6);
                            setValue(`materials.${index}.extra_qty`, 0);
                            setValue(`materials.${index}.total_qty`, a6);
                            const divBy = Number(m.divide_by) || 8;
                            setValue(`materials.${index}.sheet_qty`, Math.ceil(a6 / divBy));
                            return;
                          }

                          const isDividedCat = cat === 'Брошур' || cat === 'Флаер' || cat === 'Хортой маягт' || cat === 'Нэрийн хуудас';
                          const a7 = getA7Size();
                          const pDiv = isDividedCat ? (calculatePaperDivision(m.print_size || 'A2', a7) || 1) : 1;
                          const isManualBase = Boolean(m.is_manual_base);
                          const newBase = isManualBase ? currentBase : (isDividedCat ? Math.ceil(a6 / pDiv) : a6);
                          setValue(`materials.${index}.base_qty`, newBase);

                          if (aux.isAux) {
                            const a7 = getA7Size();
                            const specs = getHardcoverAuxiliarySpecs(a7);
                            if (aux.type === 'cardboard') {
                              const isCalendar = formValues.category === 'Календар' || formValues.category === 'Календарь' || formValues.binding_type === 'Спираль';
                              const cDiv = isCalendar ? (specs.standCardboardDiv || 8) : specs.cardboardDiv;
                              const cardboardPieces = isCalendar ? newBase : newBase * 2;
                              setValue(`materials.${index}.base_qty`, cardboardPieces);
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, cardboardPieces);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(cardboardPieces / cDiv));
                              return;
                            }
                            if (aux.type === 'spiral_wire') {
                              const loops = getSpiralLoops(a7);
                              const totalLoops = newBase * loops;
                              setValue(`materials.${index}.base_qty`, totalLoops);
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, totalLoops);
                              setValue(`materials.${index}.sheet_qty`, totalLoops);
                              return;
                            }
                            if (aux.type === 'stand_lining') {
                              const lDiv = specs.standLiningDiv || 7;
                              setValue(`materials.${index}.base_qty`, newBase);
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(newBase / lDiv));
                              return;
                            }
                            if (aux.type === 'endpaper_super') {
                              const superSpecs = getSuperCoverSpecs(a7);
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(newBase / superSpecs.endpaperDiv));
                              return;
                            }
                            if (aux.type === 'super_cover') {
                              const superSpecs = getSuperCoverSpecs(a7);
                              const coverTotal = newBase + 100;
                              setValue(`materials.${index}.extra_qty`, 100);
                              setValue(`materials.${index}.total_qty`, coverTotal);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(coverTotal / superSpecs.coverDiv));
                              return;
                            }
                            if (aux.type === 'endpaper_plain') {
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(newBase / specs.endpaperDiv));
                              return;
                            }
                            if (aux.type === 'capital') {
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(newBase / specs.headbandDiv));
                              return;
                            }
                            if (aux.type === 'ribbon') {
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(newBase * specs.ribbonLength));
                              return;
                            }
                            if (aux.type === 'strap') {
                              setValue(`materials.${index}.extra_qty`, 0);
                              setValue(`materials.${index}.total_qty`, newBase * 2);
                              setValue(`materials.${index}.sheet_qty`, newBase * 2);
                              return;
                            }
                            if (aux.type === 'endpaper_printed') {
                              const epTotal = (newBase * specs.endpaperPrinted.baseMultiplier) + specs.endpaperPrinted.extra;
                              setValue(`materials.${index}.extra_qty`, specs.endpaperPrinted.extra);
                              setValue(`materials.${index}.total_qty`, epTotal);
                              setValue(`materials.${index}.sheet_qty`, Math.ceil(epTotal / specs.endpaperPrinted.divBy));
                              return;
                            }
                            if (aux.type === 'coating') {
                              const coverMat = materials.find((row: any) => row.is_cover);
                              const mainMat = materials.find((row: any) => {
                                const a = getMaterialType(row.material_name, row.notes);
                                return !a.isNonPrinted && !a.isAux && a.type !== 'coating' && a.type !== 'ctp';
                              });
                              const targetMat = coverMat || mainMat;
                              const targetPressNum = Number(targetMat?.press_sheet) > 0 ? Number(targetMat?.press_sheet) : 1;
                              const formCat = getValues('category');
                              const isBagCategory = formCat === 'Тор' || formCat === 'Цаасан тор' || (getValues('size') && String(getValues('size')).startsWith('Тор'));
                              const rawBase = targetMat && Number(targetMat.base_qty) > 0 ? Number(targetMat.base_qty) : newBase;
                              const targetBase = isBagCategory ? Math.round(rawBase * targetPressNum) : rawBase;
                              const ops = getValues('operations') || [];
                              const coatExtra = calculateCoatingMakeready(targetBase, ops, m.notes);
                              setValue(`materials.${index}.base_qty`, targetBase);
                              setValue(`materials.${index}.extra_qty`, coatExtra);
                              setValue(`materials.${index}.is_manual_extra`, false as any);
                              const tQty = targetBase + coatExtra;
                              setValue(`materials.${index}.total_qty`, tQty);
                              setValue(`materials.${index}.divide_by`, 1);
                              const m3 = m.print_size || targetMat?.print_size || 'A3';
                              const curWidth = m.size || getCoatingWidthFromPrintSize(m3);
                              const coef = getCoatingCoefficient(curWidth || m3);
                              setValue(`materials.${index}.sheet_qty`, Number((tQty * coef).toFixed(2)));
                              return;
                            }
                          }

                          let press = Number(m.press_sheet) || 0;
                          if (press === 0 && isInnerPageMaterial(m, getValues('category'))) {
                            const b4 = Number(getValues('total_pages')) || 0;
                            if (b4 > 0) {
                              const a7 = getA7Size();
                              press = calculateInnerPressSheet(b4, m.print_size || 'A2', a7);
                              if (press > 0) {
                                setValue(`materials.${index}.press_sheet`, String(press));
                              }
                            }
                          }
                          if (isInnerPageMaterial(m, getValues('category')) && press === 0) {
                            setValue(`materials.${index}.total_qty`, 0);
                            setValue(`materials.${index}.sheet_qty`, 0);
                            return;
                          }
                          if (press === 0) press = 1;

                          const isAuxiliaryNoMakeready = aux.isAux;
                          const isManualExtra = Boolean(m.is_manual_extra);
                          const isCov = isCoverMaterial(m);
                          const rowColor = isCov ? getValues('cover_color') : getValues('inner_color');
                          const extra = isAuxiliaryNoMakeready
                            ? (Number(m.extra_qty) || 0)
                            : (isManualExtra && m.extra_qty !== undefined && Number(m.extra_qty) >= 0
                              ? Number(m.extra_qty)
                              : calculateMakeready(newBase, { category: cat, isCover: isCov, color: rowColor }));
                          if (!isManualExtra) {
                            setValue(`materials.${index}.extra_qty`, extra);
                          }
                          const divs = calculatePaperDivision(m.print_size || 'A2', a7);
                          const setups = isAuxiliaryNoMakeready ? 0 : calculateSetups(press, divs);
                          const total = (newBase * press) + (extra * setups);
                          setValue(`materials.${index}.total_qty`, total);
                          let divBy = Number(m.divide_by) || 1;
                          if (isDividedCat) {
                            const calculatedDiv = calculatePaperDivision(m.size || 'Ao', m.print_size || 'A2') || 4;
                            if (divBy !== calculatedDiv) {
                              divBy = calculatedDiv;
                              setValue(`materials.${index}.divide_by`, divBy);
                            }
                          }
                          if (!evaluateDynamicFormula(index, { base_qty: newBase })) {
                            setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy));
                          }
                        });

                        // Материал болон ажиллагаануудын хэвлэх тоог нүүрний тоотой хамт шууд шинэчлэх
                        const updatedMats = getValues('materials') || [];
                        setValue('materials', updatedMats);
                        replaceMaterials(updatedMats);
                        const currentOps = getValues('operations') || [];
                        const syncedOps = syncStandardProductionOperations(currentOps, {
                          category: getValues('category'),
                          binding_type: getValues('binding_type'),
                          total_qty: a6,
                          total_pages: Number(getValues('total_pages')) || 0,
                          cover_color: getValues('cover_color'),
                          inner_color: getValues('inner_color'),
                          materials: updatedMats,
                          size: getValues('size')
                        });
                        setValue('operations', syncedOps);
                        replaceOps(syncedOps);
                      }
                    })} />
                  </div>
                  <div className="erp-field">
                    <label title="[A7]">Бүтээгдэхүүний хэмжээ</label>
                    <Controller
                      name="size"
                      control={control}
                      render={({ field }) => {
                        const isQuickPrint = formValues.category === 'Түргэн хэвлэл' || formValues.category === 'Түргэн хэвлэл Konica';
                        const isBusinessCard = formValues.category === 'Нэрийн хуудас';
                        let sizeOptions;
                        if (isQuickPrint) {
                          sizeOptions = [
                            { value: 'А3 (8 гарах)', label: '⚡ А3 (8 гарах)' },
                            { value: 'А3 (6 гарах)', label: '⚡ А3 (6 гарах)' },
                            { value: '480х320 (А0-оос 5 гарна)', label: '⚡ 480х320 (А0-оос 5 гарна)' },
                            { value: 'А4', label: '⚡ А4' }
                          ];
                        } else if (isBusinessCard) {
                          sizeOptions = [
                            { value: '90x50', label: '90x50 мм (А2-т 40 гарна)' },
                            { value: '90x55', label: '90x55 мм (А2-т 40 гарна)' },
                            { value: 'Custom', label: 'Custom' }
                          ];
                        } else {
                          const rawSizes: string[] = (groupedConstants['SIZE'] && groupedConstants['SIZE'].length > 0)
                            ? groupedConstants['SIZE'].map((c: any) => c.value)
                            : ['A2', 'A3', 'A4', 'A5', 'A6', 'B2', 'B4', 'B5', 'B6', 'Custom'];
                          sizeOptions = [...rawSizes]
                            .sort(compareProductSizes)
                            .map(val => ({ value: val, label: val }));
                        }
                        return (
                          <CreatableSelect
                            {...field}
                            options={sizeOptions}
                            onChange={(selected: any) => {
                              const val = selected ? selected.value : '';
                              field.onChange(val);
                              recalculateMaterialsOnSizeChange(val, formValues.custom_width, formValues.custom_height);
                            }}
                            value={field.value ? { value: field.value, label: field.value } : null}
                            placeholder="Сонгох эсвэл бичих..."
                            isClearable
                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                            menuPosition="fixed"
                            classNamePrefix="react-select"
                            styles={compactSelectStyles}
                          />
                        );
                      }}
                    />
                  </div>
                  {formValues.size === 'Custom' && (
                    <>
                      <div className="erp-field">
                        <label>Өргөн (мм)</label>
                        <input type="number" placeholder="Өргөн" {...register("custom_width", {
                          valueAsNumber: true,
                          onChange: (e) => {
                            const w = Number(e.target.value) || 0;
                            recalculateMaterialsOnSizeChange('Custom', w, formValues.custom_height);
                          }
                        })} />
                      </div>
                      <div className="erp-field">
                        <label>Өндөр (мм)</label>
                        <input type="number" placeholder="Өндөр" {...register("custom_height", {
                          valueAsNumber: true,
                          onChange: (e) => {
                            const h = Number(e.target.value) || 0;
                            recalculateMaterialsOnSizeChange('Custom', formValues.custom_width, h);
                          }
                        })} />
                      </div>
                    </>
                  )}

                  <div className="erp-field">
                    <label title="[A8]">Хавтасны төрөл</label>
                    <select {...register("binding_type", {
                      onChange: (e) => {
                        const bt = e.target.value;
                        const b4 = Number(getValues('total_pages')) || 0;
                        const a7 = getA7Size();
                        const totalQ = Number(getValues('total_qty')) || 0;
                        const materials = getValues('materials') || [];
                        materials.forEach((m, index) => {
                          const isCover = m.is_cover || false;
                          if (!isCover) return;

                          const categoryConfig = productCategories.find((c: any) => c.name === getValues('category')) || {};
                          if (categoryConfig.calc_mode === 'STANDARD_MODE') return;
                          const coverLogic = getCoverLogic(a7, bt, coverRules);
                          if (coverLogic) {
                            const m4 = coverLogic.pressSheet;
                            const divBy = coverLogic.divideBy;
                            setValue(`materials.${index}.press_sheet`, String(m4));
                            setValue(`materials.${index}.divide_by`, divBy);
                            if (coverLogic?.printSize) {
                              setValue(`materials.${index}.print_size`, coverLogic.printSize);
                            }

                            const base = Number(m.base_qty) > 0 ? Number(m.base_qty) : totalQ;
                            if (base > 0 && Number(m.base_qty) !== base) {
                              setValue(`materials.${index}.base_qty`, base);
                            }
                            const extra = calculateMakeready(base, { category: getValues('category'), isCover: true, color: getValues('cover_color') });
                            setValue(`materials.${index}.extra_qty`, extra);
                            const divs = calculatePaperDivision(coverLogic?.printSize || m.print_size || 'A2', a7);
                            const setups = calculateSetups(m4, divs);
                            const total = (base * m4) + (extra * setups);
                            setValue(`materials.${index}.total_qty`, total);
                            if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) { setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy)); }
                          }
                        });

                        const isCalendarCat = getValues('category') === 'Календар' || getValues('category') === 'Календарь';

                        if (isCalendarCat) {
                          if (bt === 'Хатуу суурьтай' || bt === 'Хатуу хавтастай') {
                            const specs = getHardcoverAuxiliarySpecs(a7);
                            const curMats = getValues('materials') || [];
                            const cleanMats = curMats.filter((m: any) => {
                              const name = (m.material_name || '').toLowerCase();
                              const notes = (m.notes || '').toLowerCase();
                              return !name.includes('хайрцаг') && !notes.includes('зөөлөн суурь');
                            });

                            const hasCardboard = cleanMats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'cardboard');
                            if (!hasCardboard) {
                              const cDiv = specs.standCardboardDiv || 8;
                              cleanMats.push({
                                material_name: 'Картон 2 A0 (889x1194)',
                                size: 'A0',
                                print_size: '',
                                press_sheet: '1',
                                base_qty: totalQ,
                                extra_qty: 0,
                                total_qty: totalQ,
                                divide_by: cDiv,
                                sheet_qty: Math.ceil(totalQ / cDiv),
                                unit_cost: 6300,
                                notes: `Суурийн картон (${cDiv}ш гарна)`,
                                is_cover: false
                              });
                            }

                            const hasWrapper = cleanMats.some((m: any) => (m.notes || '').includes('Суурийн цаас') || (m.notes || '').includes('Суурь'));
                            if (!hasWrapper) {
                              cleanMats.push({
                                material_name: 'Мат цаас 157гр A0 (889x1194)',
                                size: 'A0',
                                print_size: 'A2',
                                press_sheet: '1.0',
                                base_qty: totalQ,
                                extra_qty: 100,
                                total_qty: totalQ + 100,
                                divide_by: 4,
                                sheet_qty: Math.ceil((totalQ + 100) / 4),
                                unit_cost: 940,
                                notes: 'Суурийн цаас (Матт 157гр)',
                                is_cover: false
                              });
                            }

                            const hasLining = cleanMats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'stand_lining');
                            if (!hasLining) {
                              const lDiv = specs.standLiningDiv || 7;
                              cleanMats.push({
                                material_name: 'Мат цаас 200гр A0 (889x1194)',
                                size: 'A0',
                                print_size: '',
                                press_sheet: '—',
                                base_qty: totalQ,
                                extra_qty: 0,
                                total_qty: totalQ,
                                divide_by: lDiv,
                                sheet_qty: Math.ceil(totalQ / lDiv),
                                unit_cost: 1200,
                                notes: 'Суурийн дотор цаас (Под)',
                                is_cover: false
                              });
                            }

                            const hasWire = cleanMats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'spiral_wire');
                            if (!hasWire) {
                              const loops = getSpiralLoops(a7);
                              cleanMats.push({
                                material_name: 'Нуруу Хятад 5/16',
                                size: '',
                                print_size: '',
                                press_sheet: '—',
                                base_qty: totalQ * loops,
                                extra_qty: 0,
                                total_qty: totalQ * loops,
                                divide_by: 1,
                                sheet_qty: totalQ * loops,
                                unit_cost: 5,
                                notes: `Спираль нуруу (${loops} нүх)`,
                                is_cover: false
                              });
                            }

                            setValue('materials', cleanMats);
                            replaceMaterials(cleanMats);
                          } else if (bt === 'Зөөлөн суурьтай') {
                            const curMats = getValues('materials') || [];
                            const cleanMats = curMats.filter((m: any) => {
                              const aux = getMaterialType(m.material_name, m.notes);
                              const notes = (m.notes || '').toLowerCase();
                              const isStandAux = aux.type === 'cardboard' || aux.type === 'stand_lining' || notes.includes('суурийн цаас') || notes.includes('суурийн картон') || notes.includes('под');
                              return !isStandAux;
                            });

                            const hasStand = cleanMats.some((m: any) => (m.material_name || '').includes('Хайрцаг') || (m.notes || '').includes('Зөөлөн суурь'));
                            if (!hasStand) {
                              cleanMats.push({
                                material_name: 'Хайрцагны цаас 300гр A0 (889x1194)',
                                size: 'A0',
                                print_size: 'A2',
                                press_sheet: '1.0',
                                base_qty: totalQ,
                                extra_qty: 100,
                                total_qty: totalQ + 100,
                                divide_by: 4,
                                sheet_qty: Math.ceil((totalQ + 100) / 4),
                                unit_cost: 1430,
                                notes: 'Зөөлөн суурь (Хайрцагны цаас 300гр)',
                                is_cover: false
                              });
                            }

                            const hasWire = cleanMats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'spiral_wire');
                            if (!hasWire) {
                              const loops = getSpiralLoops(a7);
                              cleanMats.push({
                                material_name: 'Нуруу Хятад 5/16',
                                size: '',
                                print_size: '',
                                press_sheet: '—',
                                base_qty: totalQ * loops,
                                extra_qty: 0,
                                total_qty: totalQ * loops,
                                divide_by: 1,
                                sheet_qty: totalQ * loops,
                                unit_cost: 5,
                                notes: `Спираль нуруу (${loops} нүх)`,
                                is_cover: false
                              });
                            }

                            setValue('materials', cleanMats);
                            replaceMaterials(cleanMats);

                            const curOps = getValues('operations') || [];
                            const cleanOps = curOps.filter((o: any) => !o.operation_name?.includes('Хатуу хавтас') && !o.operation_name?.includes('Суурь хийх'));
                            if (cleanOps.length !== curOps.length) {
                              setValue('operations', cleanOps);
                              replaceOps(cleanOps);
                            }
                          } else if (bt === 'Зөөлөн хавтастай') {
                            const curMats = getValues('materials') || [];
                            const cleanMats = curMats.filter((m: any) => {
                              const aux = getMaterialType(m.material_name, m.notes);
                              const name = (m.material_name || '').toLowerCase();
                              const notes = (m.notes || '').toLowerCase();
                              const isStand = aux.type === 'cardboard' || aux.type === 'stand_lining' || name.includes('хайрцаг') || notes.includes('суурь');
                              return !isStand;
                            });

                            const hasWire = cleanMats.some((m: any) => getMaterialType(m.material_name, m.notes).type === 'spiral_wire');
                            if (!hasWire) {
                              const loops = getSpiralLoops(a7);
                              cleanMats.push({
                                material_name: 'Нуруу 7/16 0.5, Хятад, 7/16',
                                size: '',
                                print_size: '',
                                press_sheet: '—',
                                base_qty: totalQ * loops,
                                extra_qty: 0,
                                total_qty: totalQ * loops,
                                divide_by: 1,
                                sheet_qty: totalQ * loops,
                                unit_cost: 10,
                                notes: `Спираль нуруу (${loops} нүх, өлгүүртэй)`,
                                is_cover: false
                              });
                            }

                            setValue('materials', cleanMats);
                            replaceMaterials(cleanMats);

                            const curOps = getValues('operations') || [];
                            const cleanOps = curOps.filter((o: any) => !o.operation_name?.includes('Хатуу хавтас') && !o.operation_name?.includes('Суурь хийх'));
                            if (cleanOps.length !== curOps.length) {
                              setValue('operations', cleanOps);
                              replaceOps(cleanOps);
                            }
                          }
                        } else if (bt.includes('хатуу')) {
                          const isBFormat = a7.startsWith('B') || a7.startsWith('В');
                          const targetCoverName = isBFormat
                            ? 'Мат цаас 157гр B1 (889x1194)'
                            : 'Мат цаас 157гр A0 (889x1194)';
                          const targetSize = isBFormat ? 'B1' : 'A0';
                          const targetPrice = isBFormat ? 710 : 940;

                          const curMats = getValues('materials') || [];
                          curMats.forEach((m: any, idx: number) => {
                            if (m.is_cover || idx === 0) {
                              setValue(`materials.${idx}.material_name`, targetCoverName);
                              setValue(`materials.${idx}.size`, targetSize);
                              setValue(`materials.${idx}.unit_cost`, targetPrice);
                              setValue(`materials.${idx}.notes`, 'Хавтасны цаас (Матт 157гр)');
                            }
                          });

                          handleAddHardcoverAuxiliary();
                        } else if (bt === 'Супер хавтастай') {
                          // Changing to 'Супер хавтастай': The main cover row (is_cover: true) is the super cover!
                          // Do NOT add auxiliary superCoverRow or endpaper (no duplicate papers).
                          const currentMats = getValues('materials') || [];
                          const cleanMats = currentMats.filter((m: any) => {
                            const aux = getMaterialType(m.material_name, m.notes);
                            if (aux.type === 'cardboard' || aux.type === 'capital' || aux.type === 'ribbon' || aux.type === 'endpaper_plain' || aux.type === 'endpaper_super' || aux.type === 'super_cover') {
                              return false;
                            }
                            return true;
                          });
                          if (cleanMats.length !== currentMats.length) {
                            setValue('materials', cleanMats);
                            replaceMaterials(cleanMats);
                          }

                          // Ensure cover is Matte 250gr
                          cleanMats.forEach((m: any, idx: number) => {
                            if (m.is_cover) {
                              if (!m.material_name || !m.material_name.includes('250гр')) {
                                setValue(`materials.${idx}.material_name`, 'Мат цаас 250гр B1 (787x1092)');
                                setValue(`materials.${idx}.size`, 'B1');
                                setValue(`materials.${idx}.unit_cost`, 1150);
                                setValue(`materials.${idx}.notes`, 'Үндсэн хавтасны цаас');
                              }
                            }
                          });

                          // Super cover is 1-sided printing: default cover_color to '4+0'
                          if (!getValues('cover_color') || getValues('cover_color') === '4+4') {
                            setValue('cover_color', '4+0');
                          }

                          // Add operation 'Супер хавтас хийх'
                          const currentOps = getValues('operations') || [];
                          const hasSuperOp = currentOps.some((o: any) => o.operation_name?.includes('Супер хавтас'));
                          if (!hasSuperOp) {
                            const nextOps = [
                              ...currentOps,
                              {
                                operation_name: 'Супер хавтас хийх',
                                qty: totalQ,
                                unit_cost: 0,
                                notes: `${a7} супер хавтас нугалах, өмсгөх`,
                                is_pricing: false,
                                production_stage: 'POST_PRESS'
                              }
                            ];
                            setValue('operations', nextOps);
                            replaceOps(nextOps);
                          }
                        } else {
                          // Changing to softcover: clean up leftover hardcover / supercover auxiliaries
                          const currentMats = getValues('materials') || [];
                          const cleanMats = currentMats.filter((m: any) => {
                            const aux = getMaterialType(m.material_name, m.notes);
                            if (aux.type === 'cardboard' || aux.type === 'capital' || aux.type === 'ribbon' || aux.type === 'endpaper_plain' || aux.type === 'endpaper_super' || aux.type === 'super_cover') {
                              return false;
                            }
                            return true;
                          });
                          if (cleanMats.length !== currentMats.length) {
                            setValue('materials', cleanMats);
                            replaceMaterials(cleanMats);
                          }
                          const currentOps = getValues('operations') || [];
                          const cleanOps = currentOps.filter((o: any) => {
                            const name = o.operation_name || '';
                            return !name.includes('Хатуу хавтас') && !name.includes('Супер хавтас');
                          });
                          if (cleanOps.length !== currentOps.length) {
                            setValue('operations', cleanOps);
                            replaceOps(cleanOps);
                          }
                        }

                        if (bt === 'Блокон оёо') {
                          const ops = getValues('operations') || [];
                          if (!ops.some(o => o.operation_name === 'Блокон оёо')) {
                            const mp = masterPrices.find(p => p.item_name === 'Блокон оёо');
                            const formula = mp?.formula?.expression || 'ceil(total_pages / 16) * total_qty';
                            const qty = evaluateOperationFormula(formula);
                            const nextOps = [
                              ...ops,
                              {
                                operation_name: 'Блокон оёо',
                                qty,
                                unit_cost: 0,
                                is_pricing: false,
                                production_stage: 'POST_PRESS',
                                is_manual: false,
                                notes: 'Утас блокон оёо'
                              }
                            ];
                            setValue('operations', nextOps);
                            replaceOps(nextOps);
                          }
                        }
                      }
                    })}>
                      <option value="">Сонгох...</option>
                      {formValues.category === 'Календар' || formValues.category === 'Календарь' ? (
                        <>
                          <option value="Хатуу суурьтай">Хатуу суурьтай (Картон суурь + Спираль)</option>
                          <option value="Зөөлөн суурьтай">Зөөлөн суурьтай (300гр суурь + Спираль)</option>
                          <option value="Зөөлөн хавтастай">Зөөлөн хавтастай (Ханын өлгүүртэй спираль)</option>
                          <option value="Спираль">Спираль</option>
                        </>
                      ) : (
                        <>
                          <option value="Наалттай">Наалттай</option>
                          <option value="Үдээстэй">Үдээстэй</option>
                          <option value="Хатуу хавтастай">Хатуу хавтастай</option>
                          <option value="Хөндлөн хатуу хавтастай">Хөндлөн хатуу хавтастай</option>
                          <option value="Супер хавтастай">Супер хавтастай</option>
                          <option value="Блокон оёо">Блокон оёо</option>
                          <option value="Спираль">Спираль</option>
                          <option value="Хатуу суурьтай">Хатуу суурьтай</option>
                          <option value="Зөөлөн суурьтай">Зөөлөн суурьтай</option>
                          <option value="Зөөлөн хавтастай">Зөөлөн хавтастай</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>

                {/* ⚡ Konica Minolta Дижитал Түргэн Хэвлэлийн Тарифт Тооцооны самбар */}
                {isQuickPrint && (
                  <div style={{
                    margin: '12px 0',
                    padding: '14px 18px',
                    background: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%)',
                    border: '1.5px solid #0284c7',
                    borderRadius: '8px',
                    boxShadow: '0 2px 4px rgba(2, 132, 199, 0.08)'
                  }}>
                    {/* Дээд хэсэг: Гарчиг ба Идэвхтэй тарифт үнийн карт */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px', borderBottom: '1px solid #bae6fd', paddingBottom: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '18px' }}>⚡</span>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '14px', color: '#0369a1', letterSpacing: '-0.01em' }}>
                            ТҮРГЭН ХЭВЛЭЛ ҮНИЙН САНАЛ (KONICA MINOLTA)
                          </div>
                          <div style={{ fontSize: '11px', color: '#0284c7' }}>
                            {activeKonicaTariff?.description || 'Албан ёсны батлагдсан тарифаар нэгж үнэ автоматаар бодогдоно'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{
                          background: '#ffffff',
                          border: '1.5px solid #0284c7',
                          borderRadius: '6px',
                          padding: '4px 12px',
                          display: 'flex',
                          alignItems: 'baseline',
                          gap: '6px'
                        }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Тарифт нэгж үнэ:</span>
                          <span style={{ fontSize: '16px', fontWeight: 800, color: '#0369a1' }}>
                            {activeKonicaTariff ? activeKonicaTariff.unitPrice.toLocaleString() : '—'} ₮
                          </span>
                          <span style={{ fontSize: '11px', color: '#94a3b8' }}>/ш</span>
                        </div>

                        {formValues.manual_unit_price === activeKonicaTariff?.unitPrice ? (
                          <span style={{ fontSize: '11px', background: '#dcfce7', color: '#166534', padding: '4px 8px', borderRadius: '4px', fontWeight: 700, border: '1px solid #86efac' }}>
                            ✅ Үнэ холбогдсон
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (activeKonicaTariff) {
                                setValue('manual_unit_price', activeKonicaTariff.unitPrice);
                              }
                            }}
                            style={{
                              background: '#0284c7',
                              color: '#ffffff',
                              border: 'none',
                              padding: '5px 10px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                            title="Тарифт үнийг захиалгын нэгж үнэ рүү оноох"
                          >
                            🔄 Тарифт үнийг оноох ({activeKonicaTariff?.unitPrice.toLocaleString()} ₮)
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 5 Дэд төрлийн сонголт (Subtype Pills) */}
                    <div style={{ marginBottom: '10px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', marginBottom: '6px', letterSpacing: '0.03em' }}>
                        Бүтээгдэхүүний дэд төрөл (Тарифын хүснэгт):
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {[
                          { key: 'PRINT_SHEET', label: 'Хэвлэлийн үнэ (1-200 ш)', hint: 'Өнгөт /A4/, Өнгөт /A3/' },
                          { key: 'PRINT_MULTI_PAGE', label: 'Хуудастай хэвлэлийн үнэ (1-100 ш)', hint: 'Өнгөт /A4/' },
                          { key: 'OFFICIAL_BLANK', label: 'Албан бланк (100 гр)', hint: 'A5 (330₮), A4 (440₮)' },
                          { key: 'BUSINESS_CARD', label: 'Нэрийн хуудас', hint: '300 гр матт цаас, Арт цаас, Лактай, Булан дугуйлах' },
                          { key: 'BLACK_BOOK', label: 'Хар ном (Номын гөлгөр шар 80 гр)', hint: 'A5, A4, A3' }
                        ].map(item => {
                          const isActive = konicaSubtype === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => handleSelectKonicaSubtype(item.key as KonicaSubtype)}
                              style={{
                                padding: '6px 12px',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: isActive ? 700 : 500,
                                color: isActive ? '#ffffff' : '#1e293b',
                                backgroundColor: isActive ? '#0284c7' : '#ffffff',
                                border: isActive ? '1px solid #0369a1' : '1px solid #cbd5e1',
                                cursor: 'pointer',
                                boxShadow: isActive ? '0 1px 3px rgba(2, 132, 199, 0.3)' : 'none',
                                transition: 'all 0.15s ease'
                              }}
                              title={item.hint}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Дэд сонголтуудын эгнээ (Subtype specifics) */}
                    <div style={{ background: '#ffffff', border: '1px solid #bae6fd', borderRadius: '6px', padding: '10px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px' }}>

                      {/* 1. Өнгөт хуудас & Хуудастай товхимол сонголтууд */}
                      {(konicaSubtype === 'PRINT_SHEET' || konicaSubtype === 'PRINT_MULTI_PAGE') && (
                        <>
                          {konicaSubtype === 'PRINT_SHEET' && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Формат:</span>
                              {[
                                { label: 'Өнгөт /A4/', val: 'А4' },
                                { label: 'Өнгөт /A3/ (8 гарах)', val: 'А3 (8 гарах)' },
                                { label: 'Өнгөт /A3/ (6 гарах)', val: 'А3 (6 гарах)' },
                                { label: '480х320 (5 гарна)', val: '480х320 (А0-оос 5 гарна)' }
                              ].map(s => {
                                const isCur = formValues.size === s.val;
                                return (
                                  <button
                                    key={s.val}
                                    type="button"
                                    onClick={() => handleSelectKonicaSize(s.val)}
                                    style={{
                                      padding: '3px 8px',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      fontWeight: isCur ? 700 : 500,
                                      background: isCur ? '#0284c7' : '#f1f5f9',
                                      color: isCur ? '#ffffff' : '#334155',
                                      border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {s.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Грамм:</span>
                            {[105, 128, 157, 200, 250, 300].map(g => {
                              const curGram = parseGrammage(formValues.materials?.[0]?.material_name, 250);
                              const isCur = curGram === g;
                              return (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => handleSelectKonicaGrammage(g)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {g} гр
                                </button>
                              );
                            })}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Тал:</span>
                            {[
                              { label: '1 тал', val: 1 as const },
                              { label: '2 тал', val: 2 as const }
                            ].map(side => {
                              const curSide = parseSidesFromColor(formValues.cover_color);
                              const isCur = curSide === side.val;
                              return (
                                <button
                                  key={side.val}
                                  type="button"
                                  onClick={() => handleSelectKonicaSides(side.val)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {side.label}
                                </button>
                              );
                            })}
                          </div>

                          {konicaSubtype === 'PRINT_MULTI_PAGE' && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Нүүр:</span>
                              {[8, 12, 16, 20, 24, 32, 48].map(p => (
                                <button
                                  key={p}
                                  type="button"
                                  onClick={() => {
                                    setValue('total_pages', p);
                                  }}
                                  style={{
                                    padding: '2px 6px',
                                    borderRadius: '3px',
                                    fontSize: '10.5px',
                                    background: Number(formValues.total_pages) === p ? '#0284c7' : '#f8fafc',
                                    color: Number(formValues.total_pages) === p ? '#fff' : '#475569',
                                    border: '1px solid #cbd5e1',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {p}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}

                      {/* 2. Албан бланк (100 гр) сонголтууд */}
                      {konicaSubtype === 'OFFICIAL_BLANK' && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Хэмжээ:</span>
                            {[
                              { label: 'А5 (330 ₮)', val: 'A5' },
                              { label: 'А4 (440 ₮)', val: 'A4' }
                            ].map(s => {
                              const isCur = formValues.size === s.val || (s.val === 'A4' && formValues.size === 'А4');
                              return (
                                <button
                                  key={s.val}
                                  type="button"
                                  onClick={() => handleSelectKonicaSize(s.val)}
                                  style={{
                                    padding: '4px 10px',
                                    borderRadius: '4px',
                                    fontSize: '11.5px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {s.label}
                                </button>
                              );
                            })}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            100 гр
                          </div>
                        </>
                      )}

                      {/* 3. Нэрийн хуудас сонголтууд */}
                      {konicaSubtype === 'BUSINESS_CARD' && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Цаас:</span>
                            {[
                              { label: '300 гр матт цаас (330/440₮)', val: '300 гр матт цаас' },
                              { label: 'Арт цаас (550/660₮)', val: 'Арт цаас' },
                              { label: 'Лактай (880₮)', val: 'Лактай' }
                            ].map(c => {
                              const isCur = konicaPaperType === c.val;
                              return (
                                <button
                                  key={c.val}
                                  type="button"
                                  onClick={() => handleSelectCardType(c.val)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {c.label}
                                </button>
                              );
                            })}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Тал:</span>
                            {[
                              { label: '1 тал', val: 1 as const },
                              { label: '2 тал', val: 2 as const }
                            ].map(side => {
                              const curSide = parseSidesFromColor(formValues.cover_color);
                              const isCur = curSide === side.val;
                              return (
                                <button
                                  key={side.val}
                                  type="button"
                                  onClick={() => handleSelectKonicaSides(side.val)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {side.label}
                                </button>
                              );
                            })}
                          </div>

                          <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '11px', fontWeight: 600, color: '#1e293b', background: konicaRoundedCorners ? '#e0f2fe' : '#f8fafc', padding: '3px 8px', borderRadius: '4px', border: konicaRoundedCorners ? '1px solid #0284c7' : '1px solid #cbd5e1' }}>
                            <input
                              type="checkbox"
                              checked={konicaRoundedCorners}
                              onChange={handleToggleRoundedCorners}
                            />
                            <span>Булан дугуйлах (+50₮)</span>
                          </label>
                        </>
                      )}

                      {/* 4. Хар ном сонголтууд */}
                      {konicaSubtype === 'BLACK_BOOK' && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Хэмжээ [Номын гөлгөр шар 80 гр]:</span>
                            {[
                              { label: 'A5 (150/300₮)', val: 'A5' },
                              { label: 'A4 (200/400₮)', val: 'A4' },
                              { label: 'A3 (300/600₮)', val: 'A3' }
                            ].map(s => {
                              const isCur = formValues.size === s.val;
                              return (
                                <button
                                  key={s.val}
                                  type="button"
                                  onClick={() => handleSelectKonicaSize(s.val)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {s.label}
                                </button>
                              );
                            })}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Тал:</span>
                            {[
                              { label: '1 тал', val: 1 as const },
                              { label: '2 тал', val: 2 as const }
                            ].map(side => {
                              const curSide = parseSidesFromColor(formValues.cover_color);
                              const isCur = curSide === side.val;
                              return (
                                <button
                                  key={side.val}
                                  type="button"
                                  onClick={() => handleSelectKonicaSides(side.val)}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: isCur ? 700 : 500,
                                    background: isCur ? '#0284c7' : '#f1f5f9',
                                    color: isCur ? '#ffffff' : '#334155',
                                    border: isCur ? '1px solid #0369a1' : '1px solid #e2e8f0',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {side.label}
                                </button>
                              );
                            })}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Нүүр:</span>
                            {[16, 20, 32, 50, 64, 100, 160].map(p => (
                              <button
                                key={p}
                                type="button"
                                onClick={() => {
                                  setValue('total_pages', p);
                                }}
                                style={{
                                  padding: '2px 6px',
                                  borderRadius: '3px',
                                  fontSize: '10.5px',
                                  background: Number(formValues.total_pages) === p ? '#0284c7' : '#f8fafc',
                                  color: Number(formValues.total_pages) === p ? '#fff' : '#475569',
                                  border: '1px solid #cbd5e1',
                                  cursor: 'pointer'
                                }}
                              >
                                {p}
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                    </div>
                  </div>
                )}

                {/* 2-р эгнээ: Эх бэлтгэл ба Нэмэлт сонголтууд цэгцтэй нэг эгнээнд */}
                <div className="erp-sec2-row2">
                  <div className="erp-field" style={{ width: '180px', flexShrink: 0 }}>
                    <label>Эх бэлтгэлийн төлөв</label>
                    <select {...register("design_status", {
                      onChange: (e) => {
                        const val = e.target.value;
                        setValue('needs_design', val !== 'Эх бэлэн');
                        if (val === 'Эх бэлтгэл хийх') {
                          setValue('design_cost', 20000);
                        } else if (val === 'Засварлах шаардлагатай') {
                          setValue('design_cost', 10000);
                        } else {
                          setValue('design_cost', 0);
                        }
                      }
                    })}>
                      <option value="Эх бэлэн">Эх бэлэн</option>
                      <option value="Эх бэлтгэл хийх">Эх бэлтгэл хийх</option>
                      <option value="Засварлах шаардлагатай">Засварлах шаардлагатай</option>
                    </select>
                  </div>
                  {formValues.design_status !== 'Эх бэлэн' && (
                    <div className="erp-field" style={{ width: '130px', flexShrink: 0 }}>
                      <label>Эх бэлтгэлийн үнэ (₮)</label>
                      <input type="number" {...register("design_cost", { valueAsNumber: true })} />
                    </div>
                  )}

                  {/* Нэмэлт тохиргоо - Section 2 Dedicated Options Bar */}
                  {(() => {
                    const hasSpotUV = Boolean(formValues.operations?.some(o => o.operation_name === 'Лак (Хэсэгчилсэн)'));
                    const hasRoughUV = Boolean(formValues.operations?.some(o => o.operation_name === 'Лак (Барзгар)'));
                    const hasEmboss = Boolean(formValues.operations?.some(o => o.operation_name === 'Эмбосс'));
                    const activeClicheTypes = CLICHE_TYPES.filter(type =>
                      formValues.operations?.some(o => o.operation_name === `Клише (${type})`)
                    );
                    const hasCliche = activeClicheTypes.length > 0;
                    const coatingMat = formValues.materials?.find(m => (m.material_name || '').includes('Бүрэлт'));
                    const isMattCoating = Boolean(coatingMat && (coatingMat.material_name || '').toLowerCase().includes('матт'));
                    const isGlossCoating = Boolean(coatingMat && (coatingMat.material_name || '').toLowerCase().includes('гялгар'));
                    const isHardcoverType = formValues.binding_type === 'Хатуу хавтастай' || formValues.binding_type === 'Хөндлөн хатуу хавтастай' || formValues.binding_type === 'Супер хавтастай' || formValues.category === 'Ном хар' || formValues.category === 'Ном өнгөт';

                    return (
                      <div className="erp-field" style={{ flex: 1, minWidth: '320px' }}>
                        <label>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ color: '#d97706' }}>✨</span>
                            <span>Нэмэлт сонголтууд & өнгөлгөө</span>
                          </span>
                          <span className="tag" style={{ fontSize: '9.5px', background: '#fef3c7', color: '#92400e' }}>Шуурхай</span>
                        </label>
                        <div className="erp-addon-bar">
                          {isHardcoverType && (
                            <>
                              <label className={`erp-toggle-chip ${formValues.has_super_cover ? 'active' : ''}`}>
                                <input
                                  type="checkbox"
                                  {...register("has_super_cover", {
                                    onChange: (e) => {
                                      if (e.target.checked) {
                                        handleAddSuperCoverAuxiliary();
                                      } else {
                                        const existingMats = getValues('materials') || [];
                                        const cleanMats = existingMats.filter(m => {
                                          const n = (m.material_name || '').toLowerCase();
                                          const notes = (m.notes || '').toLowerCase();
                                          return !notes.includes('супер хавтас') && !n.includes('супер хавтас') && !notes.includes('супер');
                                        });
                                        setValue('materials', cleanMats);
                                        replaceMaterials(cleanMats);
                                        const existingOps = getValues('operations') || [];
                                        const nextOps = existingOps.filter(o => !o.operation_name?.includes('Супер хавтас'));
                                        setValue('operations', nextOps);
                                        replaceOps(nextOps);
                                      }
                                    }
                                  })}
                                />
                                <span>🧥 Супер</span>
                              </label>

                              {(formValues.binding_type === 'Хатуу хавтастай' || formValues.binding_type === 'Хөндлөн хатуу хавтастай') && (
                                <>
                                  <label className={`erp-toggle-chip ${formValues.has_printed_endpaper ? 'active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      {...register("has_printed_endpaper", {
                                        onChange: (e) => {
                                          if (isHardcoverCalculated) {
                                            handleAddHardcoverAuxiliary({ isPrintedEndpaper: e.target.checked });
                                          }
                                        }
                                      })}
                                    />
                                    <span>📄 Форзац</span>
                                  </label>

                                  <label className={`erp-toggle-chip ${formValues.has_bookmark ? 'active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      {...register("has_bookmark", {
                                        onChange: (e) => {
                                          if (isHardcoverCalculated) {
                                            handleAddHardcoverAuxiliary({ hasRibbon: e.target.checked });
                                          }
                                        }
                                      })}
                                    />
                                    <span>🔖 Тууз</span>
                                  </label>
                                </>
                              )}
                              <div style={{ width: '1px', height: '16px', background: '#cbd5e1', margin: '0 2px', flexShrink: 0 }} />
                            </>
                          )}

                          {/* Бүрэлтийн сонголтууд (Матт, Гялгар, болон 10 төрлийн бүрэлтийн сонголт) */}
                          <label
                            className={`erp-toggle-chip ${isMattCoating ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleCoating('Матт'); }}
                            title="Матт бүрэлт нэмэх / хасах"
                          >
                            <input type="checkbox" checked={isMattCoating} readOnly />
                            <span>✨ Матт бүрэлт</span>
                          </label>

                          <label
                            className={`erp-toggle-chip ${isGlossCoating ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleCoating('Гялгар'); }}
                            title="Гялгар бүрэлт нэмэх / хасах"
                          >
                            <input type="checkbox" checked={isGlossCoating} readOnly />
                            <span>✨ Гялгар бүрэлт</span>
                          </label>

                          <select
                            value={coatingMat?.material_name || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) {
                                if (coatingMat) toggleCoating(coatingMat.material_name);
                              } else {
                                toggleCoating(val);
                              }
                            }}
                            style={{
                              height: '26px',
                              fontSize: '11.5px',
                              borderRadius: '4px',
                              border: coatingMat ? '1px solid #10b981' : '1px solid #cbd5e1',
                              backgroundColor: coatingMat ? '#f0fdf4' : 'white',
                              color: coatingMat ? '#065f46' : '#334155',
                              fontWeight: coatingMat ? 600 : 400,
                              padding: '0 6px',
                              cursor: 'pointer',
                              outline: 'none',
                              width: 'auto',
                              minWidth: '175px',
                              maxWidth: '230px',
                              flexShrink: 0
                            }}
                            title="Бүрэлтийн материал ба хэмжээг шууд сонгох (10 төрөл)"
                          >
                            <option value="">-- Бүрэлт сонгох (10 төрөл) --</option>
                            <optgroup label="✨ Хятад гялгар">
                              <option value="Бүрэлт гялгар Хятад 36 см">Бүрэлт гялгар Хятад 36 см (36см / B3/A3)</option>
                              <option value="Бүрэлт гялгар Хятад 44 см">Бүрэлт гялгар Хятад 44 см (44см / A2)</option>
                              <option value="Бүрэлт гялгар Хятад 54 см">Бүрэлт гялгар Хятад 54 см (54см / B2)</option>
                            </optgroup>
                            <optgroup label="✨ Хятад матт">
                              <option value="Бүрэлт матт Хятад 36 см">Бүрэлт матт Хятад 36 см (36см / B3/A3)</option>
                              <option value="Бүрэлт матт Хятад 44 см">Бүрэлт матт Хятад 44 см (44см / A2)</option>
                              <option value="Бүрэлт матт Хятад 54 см">Бүрэлт матт Хятад 54 см (54см / B2)</option>
                            </optgroup>
                            <optgroup label="✨ Солонгос / Тусгай">
                              <option value="Бүрэлт Илгэн Со 44 см">Бүрэлт Илгэн Со 44 см (44см / A2)</option>
                              <option value="Бүрэлт гялгар/эмбосстой Со 36см">Бүрэлт гялгар/эмбосстой Со 36см (36см / B3/A3)</option>
                              <option value="Бүрэлт матт/эмбосстой Со 36см">Бүрэлт матт/эмбосстой Со 36см (36см / B3/A3)</option>
                              <option value="Бүрэлт матт/эмбосстой Со 44см">Бүрэлт матт/эмбосстой Со 44см (44см / A2)</option>
                            </optgroup>
                          </select>

                          <div style={{ width: '1px', height: '16px', background: '#cbd5e1', margin: '0 2px', flexShrink: 0 }} />

                          {/* Гадаргуугийн тусгай өнгөлгөөний сонголтууд */}
                          <label
                            className={`erp-toggle-chip ${hasSpotUV ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleFinishingOp('Лак (Хэсэгчилсэн)', 150); }}
                          >
                            <input type="checkbox" checked={hasSpotUV} readOnly />
                            <span>✨ Хэсэгчилсэн лак</span>
                          </label>

                          <label
                            className={`erp-toggle-chip ${hasRoughUV ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleFinishingOp('Лак (Барзгар)', 250); }}
                          >
                            <input type="checkbox" checked={hasRoughUV} readOnly />
                            <span>✨ Барзгар лак</span>
                          </label>

                          <label
                            className={`erp-toggle-chip ${hasEmboss ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleFinishingOp('Эмбосс', 150); }}
                          >
                            <input type="checkbox" checked={hasEmboss} readOnly />
                            <span>✨ Эмбосс</span>
                          </label>

                          <label
                            className={`erp-toggle-chip ${hasCliche ? 'active' : ''}`}
                            onClick={(e) => { e.preventDefault(); toggleAllCliche(); }}
                          >
                            <input type="checkbox" checked={hasCliche} readOnly />
                            <span>✨ Клише {hasCliche ? '▾' : ''}</span>
                          </label>

                          {/* Клише задрах 5 дэд сонголтууд */}
                          {hasCliche && (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', background: '#fff', padding: '1px 6px', borderRadius: '4px', border: '1px solid #cbd5e1' }}>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', marginRight: '2px' }}>Фольга:</span>
                              {CLICHE_TYPES.map(type => {
                                const opName = `Клише (${type})`;
                                const isChecked = formValues.operations?.some(o => o.operation_name === opName);
                                const cost = type === 'Бүтэн' ? 250 : 200;
                                return (
                                  <button
                                    key={type}
                                    type="button"
                                    onClick={() => toggleFinishingOp(opName, cost)}
                                    style={{
                                      padding: '1px 6px',
                                      fontSize: '11px',
                                      fontWeight: isChecked ? 700 : 500,
                                      borderRadius: '3px',
                                      border: isChecked ? '1px solid #d97706' : '1px solid #cbd5e1',
                                      background: isChecked ? '#fef3c7' : '#ffffff',
                                      color: isChecked ? '#92400e' : '#475569',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '2px'
                                    }}
                                  >
                                    {isChecked && <span style={{ color: '#d97706', fontWeight: 'bold' }}>✓</span>}
                                    <span>{type}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {(formValues.category === 'Тор' || formValues.category === 'Цаасан тор') && (
                  <div style={{ marginTop: '1.5rem', padding: '1rem', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <h4 style={{ margin: 0, color: '#1e293b', fontSize: '1rem', fontWeight: 'bold' }}>🛍️ Торны хэмжээ (см) болон Дэлгээс</h4>
                        <CalculationHelpBadge
                          title="Цаасан торны дэлгээс хэмжээ"
                          formula="Дэлгээс Өргөн = (Өргөн + Хажуу) × 2 | Дэлгээс Өндөр = Өндөр + Амсар (6см) + Ёроол (6см)"
                          liveCalculation={`Дэлгээс: ${((bagDims.width + bagDims.gusset) * 2)}х{(bagDims.height + bagDims.topFold + bagDims.bottomFold)} см`}
                          details={[
                            "3 хэмжээст торыг хэвлэлийн цаасан дээр дэлгэхэд хажуу болон нугалааснууд нэмэгдэн тооцогдоно.",
                            "Амсар болон Ёроол нугалааг стандартаар тус бүр 6 см гэж авна."
                          ]}
                        />
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <select
                          style={{ fontSize: '0.85rem', padding: '0.4rem 0.6rem', borderRadius: '0.375rem', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#1e293b', minWidth: '220px' }}
                          value={selectedBagPreset}
                          onChange={(e) => handleSelectBagPreset(e.target.value)}
                        >
                          <option value="">-- Бэлэн стандарт хэмжээ сонгох --</option>
                          {allBagPresets.map((p, idx) => (
                            <option key={idx} value={p.label}>
                              {p.label} {p.desc ? `(${p.desc})` : ''}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={isSavingPreset}
                          onClick={handleSaveBagPreset}
                          className="btn btn-outline"
                          style={{ fontSize: '0.825rem', padding: '0.4rem 0.75rem', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                          title="Одоо оруулсан торны хэмжээг системд бэлдэц болгон хадгалах"
                        >
                          <span>💾</span>
                          <span>{isSavingPreset ? 'Хадгалж байна...' : 'Хэмжээ хадгалах'}</span>
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '1rem' }}>
                      <div className="erp-field">
                        <label>Өндөр (см)</label>
                        <input
                          type="number"
                          step="any"
                          value={bagDims.height}
                          onChange={(e) => {
                            const h = Number(e.target.value) || 0;
                            updateBagDimensions({ ...bagDims, height: h });
                          }}
                        />
                      </div>
                      <div className="erp-field">
                        <label>Өргөн (см)</label>
                        <input
                          type="number"
                          step="any"
                          value={bagDims.width}
                          onChange={(e) => {
                            const w = Number(e.target.value) || 0;
                            updateBagDimensions({ ...bagDims, width: w });
                          }}
                        />
                      </div>
                      <div className="erp-field">
                        <label>Хажуу (см)</label>
                        <input
                          type="number"
                          step="any"
                          value={bagDims.gusset}
                          onChange={(e) => {
                            const g = Number(e.target.value) || 0;
                            updateBagDimensions({ ...bagDims, gusset: g });
                          }}
                        />
                      </div>
                      <div className="erp-field">
                        <label>Амсар нугалаа (см)</label>
                        <input
                          type="number"
                          step="any"
                          value={bagDims.topFold}
                          onChange={(e) => {
                            const tf = Number(e.target.value) || 0;
                            updateBagDimensions({ ...bagDims, topFold: tf });
                          }}
                        />
                      </div>
                      <div className="erp-field">
                        <label>Ёроол нугалаа (см)</label>
                        <input
                          type="number"
                          step="any"
                          value={bagDims.bottomFold}
                          onChange={(e) => {
                            const bf = Number(e.target.value) || 0;
                            updateBagDimensions({ ...bagDims, bottomFold: bf });
                          }}
                        />
                      </div>
                    </div>

                    <div style={{ marginTop: '1rem', padding: '0.75rem', backgroundColor: '#eff6ff', borderLeft: '4px solid #3b82f6', color: '#1e3a8a', fontWeight: '500', borderRadius: '0.25rem', fontSize: '0.875rem' }}>
                      💡 Автомат бодогдсон Дэлгээс хэмжээ: <strong>Өргөн {((bagDims.width + bagDims.gusset) * 2)} см х Өндөр {(bagDims.height + bagDims.topFold + bagDims.bottomFold)} см</strong> ({((bagDims.width + bagDims.gusset) * 2) * 10}х{(bagDims.height + bagDims.topFold + bagDims.bottomFold) * 10} мм) — B2 эсвэл А2 хэвлэлийн хуудсанд 1 ш багтана.
                    </div>
                  </div>
                )}
              </SectionCard>

              {/* 2, 3, 4 Хавтас, Хавчуурга, Нүүр */}
              <SectionCard id="sec3" step="3" title="3-5. Технологийн мэдээлэл" theme="cyan" icon="⚙️">
                {(() => {
                  const currentCatConfig = productCategories.find((c: any) => c.name === formValues.category);
                  const hasCover = !currentCatConfig || currentCatConfig.has_cover;
                  const hasPages = !currentCatConfig || currentCatConfig.has_pages;
                  return (
                    <div className="erp-grid erp-grid-3">
                      <div className="erp-field">
                        <label>[B1] {hasCover ? 'Хавтасны өнгө (Гадна)' : 'Хэвлэх өнгө'}</label>
                        <select {...register("cover_color")}>
                          <option value="">Сонгох...</option>
                          {groupedConstants['COVER_COLOR'] && groupedConstants['COVER_COLOR'].length > 0 ? (
                            groupedConstants['COVER_COLOR'].map((c: any) => (
                              <option key={c.id || c.value} value={c.value}>
                                {c.value}
                              </option>
                            ))
                          ) : (
                            [
                              '1+0', '1+1', '2+0', '2+1', '2+2', '3+0', '3+1', '3+3',
                              '4+0', '4+1', '4+2', '4+4', '5+0', '5+1',
                              'алтлаг', 'бронз', 'мөнгөлөг'
                            ].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))
                          )}
                        </select>
                      </div>
                      <div className="erp-field">
                        <label>[B2] {hasPages ? 'Хуудасны өнгө' : 'Арын талын өнгө'}</label>
                        <select {...register("inner_color")}>
                          <option value="">Сонгох...</option>
                          {groupedConstants['INNER_COLOR'] && groupedConstants['INNER_COLOR'].length > 0 ? (
                            groupedConstants['INNER_COLOR'].map((c: any) => (
                              <option key={c.id || c.value} value={c.value}>
                                {c.value}
                              </option>
                            ))
                          ) : (
                            [
                              '1+0', '1+1', '2+0', '2+1', '2+2', '3+0', '3+1', '3+3',
                              '4+0', '4+1', '4+2', '4+4'
                            ].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))
                          )}
                          <option value="Custom (Тусгай)">Custom (Тусгай)</option>
                        </select>
                      </div>
                      {formValues.inner_color === 'Custom (Тусгай)' && (
                        <div className="erp-field">
                          <label>[B3] Хавчуурга / Тусгай хуудасны тайлбар</label>
                          <input {...register("has_bookmark")} placeholder="Жишээ: Дэлгэдэг 1 хуудас" />
                        </div>
                      )}
                      <div className="erp-field">
                        <label>[B4] Нийт нүүр {hasCover ? '(Хавтас орохгүй)' : ''}</label>
                        <input type="number" {...register("total_pages", {
                          onChange: (e) => {
                            const b4 = Number(e.target.value) || 0;
                            const a7 = getA7Size();
                            const category = getValues('category');
                            const materials = getValues('materials') || [];
                            materials.forEach((m, index) => {
                              // Хэвлэлийн хуудасыг зөвхөн Дотор хуудсан дээр бодно!
                              // Хавтас болон бусад туслах материалууд огт хөндөгдөхгүй!
                              if (!isInnerPageMaterial(m, category)) {
                                return;
                              }

                              let effectivePrintSize = m.print_size;
                              if (!effectivePrintSize) {
                                effectivePrintSize = getDefaultPrintSize(category, a7, false, getValues('binding_type'), coverRules);
                                setValue(`materials.${index}.print_size`, effectivePrintSize);
                              }

                              const m4 = calculateInnerPressSheet(b4, effectivePrintSize, a7);
                              setValue(`materials.${index}.press_sheet`, String(m4));

                              const sourceSize = m.size || (m.material_name ? parseMaterial(m.material_name).sizeName : 'A0') || 'A0';
                              const matDivs = calculatePaperDivision(sourceSize, effectivePrintSize);
                              let divBy = Number(m.divide_by) || 1;
                              if (matDivs > 0) {
                                setValue(`materials.${index}.divide_by`, matDivs);
                                divBy = matDivs;
                              }

                              if (m4 > 0) {
                                const totalQ = Number(getValues('total_qty')) || 0;
                                if (totalQ === 0) {
                                  setValue(`materials.${index}.base_qty`, 0);
                                  setValue(`materials.${index}.extra_qty`, 0);
                                  setValue(`materials.${index}.total_qty`, 0);
                                  setValue(`materials.${index}.sheet_qty`, 0);
                                  return;
                                }
                                const base = Number(m.base_qty) > 0 ? Number(m.base_qty) : totalQ;
                                if (base > 0 && Number(m.base_qty) !== base) {
                                  setValue(`materials.${index}.base_qty`, base);
                                }
                                const extra = calculateMakeready(base, { category, isCover: false, color: getValues('inner_color') });
                                setValue(`materials.${index}.extra_qty`, extra);
                                const divs = calculatePaperDivision(effectivePrintSize, a7);
                                const setups = calculateSetups(m4, divs);
                                const total = (base * m4) + (extra * setups);
                                setValue(`materials.${index}.total_qty`, total);
                                if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) {
                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy));
                                }
                              } else {
                                setValue(`materials.${index}.press_sheet`, '');
                                setValue(`materials.${index}.total_qty`, 0);
                                setValue(`materials.${index}.sheet_qty`, 0);
                              }
                            });

                            // Материал болон ажиллагаануудын хэвлэх тоог нүүрний тоотой хамт шууд шинэчлэх
                            const updatedMats = getValues('materials') || [];
                            setValue('materials', updatedMats);
                            replaceMaterials(updatedMats);
                            const currentOps = getValues('operations') || [];
                            const syncedOps = syncStandardProductionOperations(currentOps, {
                              category,
                              binding_type: getValues('binding_type'),
                              total_qty: Number(getValues('total_qty')) || 0,
                              total_pages: b4,
                              cover_color: getValues('cover_color'),
                              inner_color: getValues('inner_color'),
                              materials: updatedMats,
                              size: getValues('size')
                            });
                            setValue('operations', syncedOps);
                            replaceOps(syncedOps);
                          }
                        })} />
                      </div>
                      <input type="hidden" {...register("print_cost")} />
                    </div>
                  );
                })()}
              </SectionCard>

              {/* 6. Шаардлагатай материал */}
              <SectionCard
                id="sec6"
                step="6"
                title="6. Шаардлагатай материал"
                sub="Цаас болон туслах материалын өртөг, хэвлэлийн бодолт"
                theme="emerald"
                icon="📦"
                actions={
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: '#f1f5f9',
                      padding: '2px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      userSelect: 'none'
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsExpandedMaterial(false);
                      }}
                      style={{
                        padding: '3px 10px',
                        fontSize: '11.5px',
                        fontWeight: !isExpandedMaterial ? 700 : 500,
                        color: !isExpandedMaterial ? '#0f172a' : '#64748b',
                        background: !isExpandedMaterial ? '#ffffff' : 'transparent',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        boxShadow: !isExpandedMaterial ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                      title="Хураангуй харагдац: Борлуулалтын үндсэн үнэ, өртөг"
                    >
                      <span>📄</span>
                      <span>Хураангуй</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsExpandedMaterial(true);
                      }}
                      style={{
                        padding: '3px 10px',
                        fontSize: '11.5px',
                        fontWeight: isExpandedMaterial ? 700 : 500,
                        color: isExpandedMaterial ? '#0284c7' : '#64748b',
                        background: isExpandedMaterial ? '#ffffff' : 'transparent',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        boxShadow: isExpandedMaterial ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                      title="Дэлгэрэнгүй харагдац: Хэвлэлийн хуудас, хуваалт, хадаас, том цаасны бодолт"
                    >
                      <span>🔬</span>
                      <span>Дэлгэрэнгүй бодолт</span>
                    </button>
                  </div>
                }
              >

                {(!formValues.category || !formValues.total_qty) && (
                  <div style={{ margin: '0 0 0.6rem 0', padding: '0.4rem 0.75rem', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', fontSize: '0.78rem', color: '#1e40af', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>💡</span>
                    <span><strong>Санамж:</strong> Цаас болон материалын бодолтыг үнэн зөв ажиллуулахын тулд эхлээд дээрх <strong>Бүтээгдэхүүний ангилал</strong> болон <strong>Хэвлэгдэх тоо нийт</strong>-ийг оруулна уу.</span>
                  </div>
                )}
                <div className="table-responsive" style={{ marginBottom: '1rem' }}>
                  <table className="smart-table" style={{ width: '100%', tableLayout: 'fixed', minWidth: isExpandedMaterial ? '930px' : '500px' }}>
                    <colgroup>
                      <col style={{ width: isExpandedMaterial ? '280px' : '48%' }} />
                      {isExpandedMaterial && (
                        <>
                          <col style={{ width: '58px' }} />
                          <col style={{ width: '48px' }} />
                          <col style={{ width: '68px' }} />
                          <col style={{ width: '58px' }} />
                          <col style={{ width: '70px' }} />
                          <col style={{ width: '50px' }} />
                          <col style={{ width: '68px' }} />
                        </>
                      )}
                      <col style={{ width: isExpandedMaterial ? '68px' : '13%' }} />
                      <col style={{ width: isExpandedMaterial ? '84px' : '17%' }} />
                      <col style={{ width: isExpandedMaterial ? 'auto' : '18%' }} />
                      <col style={{ width: '30px' }} />
                    </colgroup>
                    <thead>
                      {isExpandedMaterial ? (
                        <>
                          <tr>
                            <th rowSpan={2} title="[M1] Материал (Нэр, хэмжээ)" style={{ padding: '0.3rem 0.35rem', borderRight: '1px solid #e2e8f0', fontSize: '0.74rem', color: '#334155', fontWeight: '700', textAlign: 'left', width: '280px' }}>Материал (Нэр, хэмжээ)</th>
                            <th rowSpan={2} title="[M3] Хэвлэх хэмжээ / формат" style={{ padding: '0.25rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.71rem', color: '#334155', fontWeight: '700', textAlign: 'center', width: '58px', lineHeight: 1.15 }}>
                              <div>Хэв.</div>
                              <div>хэмжээ</div>
                            </th>
                            <th rowSpan={2} title="[M4] Хэвлэлийн хуудас" style={{ padding: '0.25rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.71rem', color: '#334155', fontWeight: '700', textAlign: 'center', width: '48px', lineHeight: 1.15 }}>
                              <div>Хэвл.</div>
                              <div>хуудас</div>
                            </th>
                            <th colSpan={3} style={{ padding: '0.25rem 0.2rem', borderRight: '1px solid #e2e8f0', borderBottom: '1px solid #cbd5e1', textAlign: 'center', fontSize: '0.73rem', color: '#334155', fontWeight: '700', background: '#f1f5f9' }}>Хэвлэгдэх тоо</th>
                            <th rowSpan={2} title="[M8] Цаас хуваалт" style={{ padding: '0.25rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.71rem', color: '#334155', fontWeight: '700', textAlign: 'center', width: '50px', lineHeight: 1.15 }}>
                              <div>Цаас</div>
                              <div>хуваалт</div>
                            </th>
                            <th rowSpan={2} title="[M9] Том цаасны хэрэгцээт тоо (эсвэл бүрэлтийн метр)" style={{ padding: '0.25rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.71rem', color: '#334155', fontWeight: '700', textAlign: 'center', width: '68px', lineHeight: 1.15 }}>
                              <div>Том цаас</div>
                              <div style={{ fontSize: '0.64rem', color: '#64748b', fontWeight: 'normal' }}>(ш / м)</div>
                            </th>
                            <th colSpan={2} style={{ padding: '0.25rem 0.2rem', borderRight: '1px solid #e2e8f0', borderBottom: '1px solid #cbd5e1', textAlign: 'center', fontSize: '0.73rem', color: '#334155', fontWeight: '700', background: '#f1f5f9' }}>Өртөг (₮)</th>
                            <th rowSpan={2} title="[MC] Тэмдэглэл / Заавар" style={{ padding: '0.3rem 0.35rem', fontSize: '0.74rem', color: '#334155', fontWeight: '700', textAlign: 'left' }}>Тэмдэглэл</th>
                            <th rowSpan={2} style={{ padding: '0.2rem', width: '30px', textAlign: 'center' }}></th>
                          </tr>
                          <tr>
                            <th title="[M5] Үндсэн хэвлэгдэх хуудас" style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.68rem', color: '#475569', fontWeight: '600', textAlign: 'center', width: '68px', background: '#f8fafc' }}>Үндсэн</th>
                            <th title="[M6] Машины хадаас" style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.68rem', color: '#475569', fontWeight: '600', textAlign: 'center', width: '58px', background: '#f8fafc' }}>Хадаас</th>
                            <th title="[M7] Нийт хэвлэх тоо" style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.68rem', color: '#475569', fontWeight: '600', textAlign: 'center', width: '70px', background: '#f8fafc' }}>Бүгд</th>
                            <th title="[MA] Нэгж өртөг" style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.68rem', color: '#475569', fontWeight: '600', textAlign: 'center', width: '68px', background: '#f8fafc' }}>Нэгж</th>
                            <th title="[MB] Нийт өртөг" style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', fontSize: '0.68rem', color: '#475569', fontWeight: '600', textAlign: 'center', width: '84px', background: '#f8fafc' }}>Нийт</th>
                          </tr>
                        </>
                      ) : (
                        <tr>
                          <th style={{ padding: '0.35rem 0.4rem', borderRight: '1px solid #e2e8f0', fontSize: '0.75rem', color: '#334155', fontWeight: '700', textAlign: 'left', width: '48%' }}>Материал</th>
                          <th style={{ padding: '0.35rem 0.3rem', borderRight: '1px solid #e2e8f0', fontSize: '0.75rem', color: '#334155', fontWeight: '700', textAlign: 'center', width: '13%' }}>Нэгж өртөг</th>
                          <th style={{ padding: '0.35rem 0.4rem', borderRight: '1px solid #e2e8f0', fontSize: '0.75rem', color: '#334155', fontWeight: '700', textAlign: 'right', width: '17%' }}>Нийт өртөг</th>
                          <th style={{ padding: '0.35rem 0.3rem', borderRight: '1px solid #e2e8f0', fontSize: '0.75rem', color: '#334155', fontWeight: '700', textAlign: 'left', width: '18%' }}>Тэмдэглэл</th>
                          <th style={{ padding: '0.2rem', width: '32px', textAlign: 'center' }}></th>
                        </tr>
                      )}
                    </thead>
                    <tbody>
                      {materialFields.length === 0 && (
                        <tr>
                          <td colSpan={isExpandedMaterial ? 12 : 5} style={{ textAlign: 'center', padding: '1.2rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                            Материал оруулаагүй байна. Доорх "+ Материал нэмэх" товчийг дарж материал нэмнэ үү.
                          </td>
                        </tr>
                      )}
                      {materialFields.map((field, index) => {
                        const m = formValues.materials?.[index];
                        const amt = m?.sheet_qty || 0;
                        const tCost = amt * (m?.unit_cost || 0);

                        const currentMaterialName = formValues.materials?.[index]?.material_name || '';
                        const parsedMasterPrices = masterPrices
                          .filter(p => {
                            const c = (p.category || '').toLowerCase();
                            return c.includes('цаас') || c.includes('материал') || c.includes('paper') || c.includes('material') || c.includes('double side') || c.includes('tape');
                          })
                          .map(p => ({ ...p, ...parseMaterial(p.item_name) }));

                        const isPaperItem = (p: any) => {
                          const name = (p.item_name || '').toLowerCase();
                          const cat = (p.category || '').toLowerCase();
                          if (name.includes('ctp') || name.includes('стр') || name.includes('хавтан') || name.includes('бүрэлт') || name.includes('оосор') || name.includes('лидерин') || name.includes('капитал') || name.includes('тууз') || name.includes('скоч') || name.includes('tape') || name.includes('соронз') || (name.includes('цавуу') && !name.includes('pvc'))) {
                            return false;
                          }
                          if (name.includes('pvc') || name.includes('тусгай')) return true;
                          if (cat.includes('цаас') || cat.includes('paper')) return true;
                          if (name.includes('цаас') || name.includes('paper')) return true;
                          if (name.includes('картон') || name.includes('стикер') || name.includes('номын шар') || name.includes('крафт') || name.includes('кай')) return true;
                          return false;
                        };

                        const isCtpItem = (p: any) => {
                          const name = (p.item_name || '').toLowerCase();
                          return name.includes('ctp') || name.includes('стр') || name.includes('хавтан');
                        };

                        const isCoatingItem = (p: any) => {
                          const name = (p.item_name || '').toLowerCase();
                          return name.includes('бүрэлт');
                        };

                        const seenPaper = new Set<string>();
                        const paperItems: string[] = [];
                        parsedMasterPrices.filter(isPaperItem).forEach(p => {
                          const fullItem = (p.item_name || '').trim();
                          if (fullItem && !seenPaper.has(fullItem)) {
                            seenPaper.add(fullItem);
                            paperItems.push(fullItem);
                          }
                        });

                        const seenCtp = new Set<string>();
                        const ctpItems: string[] = [];
                        parsedMasterPrices.filter(isCtpItem).forEach(p => {
                          const fullItem = (p.item_name || '').trim();
                          if (fullItem && !seenCtp.has(fullItem)) {
                            seenCtp.add(fullItem);
                            ctpItems.push(fullItem);
                          }
                        });

                        const seenCoating = new Set<string>();
                        const coatingItems: string[] = [];
                        parsedMasterPrices.filter(isCoatingItem).forEach(p => {
                          const fullItem = (p.item_name || '').trim();
                          if (fullItem && !seenCoating.has(fullItem)) {
                            seenCoating.add(fullItem);
                            coatingItems.push(fullItem);
                          }
                        });

                        const seenOther = new Set<string>();
                        const otherItems: string[] = [];
                        parsedMasterPrices.filter(p => !isPaperItem(p) && !isCtpItem(p) && !isCoatingItem(p)).forEach(p => {
                          const fullItem = (p.item_name || '').trim();
                          if (fullItem && !seenOther.has(fullItem)) {
                            seenOther.add(fullItem);
                            otherItems.push(fullItem);
                          }
                        });

                        const allMaterialNames = [...paperItems, ...ctpItems, ...coatingItems, ...otherItems];
                        const materialOptions = [
                          ...(paperItems.length > 0 ? [{
                            label: '📄 Цаас (Нэр ба хэмжээ)',
                            options: paperItems.map(name => ({ value: name, label: name }))
                          }] : []),
                          ...(ctpItems.length > 0 ? [{
                            label: '💿 CTP хавтан',
                            options: ctpItems.map(name => ({ value: name, label: name }))
                          }] : []),
                          ...(coatingItems.length > 0 ? [{
                            label: '✨ Бүрэлт',
                            options: coatingItems.map(name => ({ value: name, label: name }))
                          }] : []),
                          ...(otherItems.length > 0 ? [{
                            label: '📦 Бусад / Туслах материал',
                            options: otherItems.map(name => ({ value: name, label: name }))
                          }] : [])
                        ];

                        const aux = getMaterialType(currentMaterialName, formValues.materials?.[index]?.notes);
                        const inputStyle = tableInputStyle;

                        const isSpecialCoating = currentMaterialName.includes('Бүрэлт');
                        const isSpecialStrap = currentMaterialName.includes('Оосор');
                        const isSpecialWire = aux.type === 'spiral_wire' || currentMaterialName.includes('Нуруу');
                        const isSpecialMat = isSpecialCoating || isSpecialStrap || isSpecialWire;
                        const isCoverRow = isCoverMaterial(formValues.materials?.[index]);
                        const curPress = Number(formValues.materials?.[index]?.press_sheet) || 0;
                        const curBase = Number(formValues.materials?.[index]?.base_qty) || 0;
                        const curExtra = Number(formValues.materials?.[index]?.extra_qty) || 0;
                        const curTotal = Number(formValues.materials?.[index]?.total_qty) || 0;
                        const curDiv = Number(formValues.materials?.[index]?.divide_by) || 1;
                        const curSheet = Number(formValues.materials?.[index]?.sheet_qty) || 0;
                        const isPrintedPaper = !aux.isNonPrinted && !aux.isAux && aux.type !== 'coating' && aux.type !== 'ctp';
                        const showFractionalHint = isPrintedPaper && curPress > 0 && curPress !== 1;
                        const disabledStyle = { ...inputStyle, backgroundColor: '#f1f5f9', color: '#94a3b8', cursor: 'not-allowed' };

                        return (
                          <tr key={field.id} style={{ borderBottom: '1px solid #e2e8f0', transition: 'background-color 0.2s', backgroundColor: isSpecialMat ? '#fdf8f6' : 'transparent' }}>
                            <td style={{ padding: '0.2rem 0.25rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: !isExpandedMaterial ? '48%' : '280px', minWidth: isExpandedMaterial ? '280px' : undefined }}>
                              <input type="hidden" {...register(`materials.${index}.size`)} />
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', width: '100%' }}>
                                <div style={{ flex: 1, minWidth: 0 }} title={formValues.materials?.[index]?.material_name || 'Материал сонгох'}>
                                  <Controller
                                    name={`materials.${index}.material_name`}
                                    control={control}
                                    render={({ field }) => {
                                      const curVal = field.value || '';
                                      let selectedMaterialOpt = null;
                                      if (curVal) {
                                        if (allMaterialNames.includes(curVal)) {
                                          selectedMaterialOpt = { value: curVal, label: curVal };
                                        } else {
                                          const matched = allMaterialNames.find(n => n === curVal || n.startsWith(curVal) || curVal.startsWith(n) || n.toLowerCase().includes(curVal.toLowerCase()));
                                          selectedMaterialOpt = matched ? { value: matched, label: matched } : { value: curVal, label: curVal };
                                        }
                                      }
                                      return (
                                        <Select
                                          {...field}
                                          value={selectedMaterialOpt}
                                          options={materialOptions}
                                          onChange={(selectedOption: any) => {
                                            const val = selectedOption ? selectedOption.value : '';
                                            field.onChange(val);
                                            if (val) {
                                              const selectedAux = getMaterialType(val);
                                              const a7 = getA7Size();
                                              const tQ = Number(getValues('total_qty'));
                                              const totalQty = isNaN(tQ) || tQ < 0 ? 0 : tQ;
                                              const isCover = Boolean(formValues.materials?.[index]?.is_cover || formValues.materials?.[index]?.notes?.includes('Хавтас'));
                                              const bt = formValues.binding_type || '';
                                              const categoryConfig = productCategories.find((c: any) => c.name === formValues.category) || {};
                                              const coverLogic = (isCover && categoryConfig.calc_mode !== 'STANDARD_MODE') ? getCoverLogic(a7, bt, coverRules) : null;

                                              const matchingPrice = parsedMasterPrices.find(p => p.item_name === val) || parsedMasterPrices.find(p => p.baseName === val);
                                              const sheetSize = extractSheetSize(val) || matchingPrice?.sizeName || 'A0';

                                              if (matchingPrice) {
                                                setValue(`materials.${index}.size`, sheetSize);
                                                setValue(`materials.${index}.unit_cost`, matchingPrice.unit_cost);
                                              } else {
                                                setValue(`materials.${index}.size`, sheetSize || '');
                                                setValue(`materials.${index}.unit_cost`, 0);
                                              }

                                              if (selectedAux.isAux) {
                                                if (selectedAux.type === 'liderin') {
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, '');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, 'Лидерин хавтасны бүрээс');
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, totalQty);
                                                  setValue(`materials.${index}.unit_cost`, matchingPrice?.unit_cost || 0);
                                                  return;
                                                }
                                                const specs = getHardcoverAuxiliarySpecs(a7);
                                                if (selectedAux.type === 'ctp') {
                                                  const ctpPriceLarge = Number(constants.find(c => c.type === 'CTP_PLATE_PRICE')?.value || '8800') || 8800;
                                                  const ctpPriceSmall = Number(constants.find(c => c.type === 'CTP_PLATE_PRICE_SMALL')?.value || '6800') || 6800;
                                                  const curPrintSize = formValues.materials?.[index]?.print_size || 'A2';
                                                  const explicitSize = extractSheetSize(val) || (val.includes('65') ? '65x55' : (val.includes('74.5') ? '74.5x60.5' : (val.includes('76') ? '76x60.5' : '76x60.5')));
                                                  const plateFormat = explicitSize || (curPrintSize.toUpperCase().startsWith('B') ? '74.5x60.5' : '76x60.5');
                                                  const ctpPrice = plateFormat === '65x55' ? ctpPriceSmall : ctpPriceLarge;

                                                  setValue(`materials.${index}.material_name`, val);
                                                  setValue(`materials.${index}.size`, plateFormat);
                                                  setValue(`materials.${index}.unit_cost`, matchingPrice?.unit_cost || ctpPrice);
                                                  setValue(`materials.${index}.is_manual_size`, true as any);
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, '1');
                                                  setValue(`materials.${index}.print_size`, curPrintSize);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  const currentBase = Number(formValues.materials?.[index]?.base_qty) || 4;
                                                  setValue(`materials.${index}.base_qty`, currentBase);
                                                  setValue(`materials.${index}.total_qty`, currentBase);
                                                  setValue(`materials.${index}.sheet_qty`, currentBase);
                                                  return;
                                                }
                                                if (selectedAux.type === 'cardboard') {
                                                  const isCalendar = formValues.category === 'Календар' || formValues.category === 'Календарь' || formValues.binding_type === 'Спираль';
                                                  const cDiv = isCalendar ? (specs.standCardboardDiv || 8) : specs.cardboardDiv;
                                                  const cardboardPieces = isCalendar ? totalQty : totalQty * 2;
                                                  setValue(`materials.${index}.divide_by`, cDiv);
                                                  setValue(`materials.${index}.press_sheet`, '1');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, isCalendar ? `Суурийн картон (${cDiv}ш гарна)` : `Хатуу хавтасны картон (${cDiv}ш гарна)`);
                                                  setValue(`materials.${index}.base_qty`, cardboardPieces);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, cardboardPieces);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(cardboardPieces / cDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'spiral_wire') {
                                                  const loops = getSpiralLoops(a7);
                                                  const totalLoops = totalQty * loops;
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, '—');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Спираль нуруу (${loops} нүх)`);
                                                  setValue(`materials.${index}.base_qty`, totalLoops);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalLoops);
                                                  setValue(`materials.${index}.sheet_qty`, totalLoops);
                                                  return;
                                                }
                                                if (selectedAux.type === 'stand_lining') {
                                                  const lDiv = specs.standLiningDiv || 7;
                                                  setValue(`materials.${index}.divide_by`, lDiv);
                                                  setValue(`materials.${index}.press_sheet`, '—');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Суурийн дотор цаас (Под)`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQty / lDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'endpaper_super') {
                                                  const superSpecs = getSuperCoverSpecs(a7);
                                                  setValue(`materials.${index}.divide_by`, superSpecs.endpaperDiv);
                                                  setValue(`materials.${index}.press_sheet`, '1');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Супер хавтасны форзац 157гр (${superSpecs.endpaperDiv} хуваалт)`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQty / superSpecs.endpaperDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'super_cover') {
                                                  const superSpecs = getSuperCoverSpecs(a7);
                                                  const coverTotal = totalQty + 100;
                                                  setValue(`materials.${index}.print_size`, superSpecs.coverPrintSize);
                                                  setValue(`materials.${index}.divide_by`, superSpecs.coverDiv);
                                                  setValue(`materials.${index}.press_sheet`, '1');
                                                  setValue(`materials.${index}.notes`, `Супер хавтас 250гр (${superSpecs.coverPrintSize}, ${superSpecs.coverDiv} хуваалт)`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 100);
                                                  setValue(`materials.${index}.total_qty`, coverTotal);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(coverTotal / superSpecs.coverDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'endpaper_plain') {
                                                  setValue(`materials.${index}.divide_by`, specs.endpaperDiv);
                                                  setValue(`materials.${index}.press_sheet`, '1');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Хэвлэлгүй форзац (${specs.endpaperDiv}ш гарна)`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQty / specs.endpaperDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'capital') {
                                                  setValue(`materials.${index}.divide_by`, specs.headbandDiv);
                                                  setValue(`materials.${index}.press_sheet`, '');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Номын капитал (${totalQty}ш / ${specs.headbandDiv})`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQty / specs.headbandDiv));
                                                  return;
                                                }
                                                if (selectedAux.type === 'ribbon') {
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, '');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.notes`, `Хавчуурга тууз (${Math.round(specs.ribbonLength * 100)}см)`);
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty);
                                                  setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQty * specs.ribbonLength));
                                                  return;
                                                }
                                                if (selectedAux.type === 'strap') {
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, '');
                                                  setValue(`materials.${index}.print_size`, '');
                                                  setValue(`materials.${index}.base_qty`, totalQty);
                                                  setValue(`materials.${index}.extra_qty`, 0);
                                                  setValue(`materials.${index}.total_qty`, totalQty * 2);
                                                  setValue(`materials.${index}.sheet_qty`, totalQty * 2);
                                                  return;
                                                }
                                                if (selectedAux.type === 'coating') {
                                                  const coverMat = (formValues.materials || []).find((m: any) => m.is_cover);
                                                  const mainMat = (formValues.materials || []).find((m: any) => {
                                                    const a = getMaterialType(m.material_name, m.notes);
                                                    return !a.isNonPrinted && !a.isAux && a.type !== 'coating' && a.type !== 'ctp';
                                                  });
                                                  const targetMat = coverMat || mainMat;
                                                  const coatingPrintSize = targetMat?.print_size || (coverMat ? getDefaultPrintSize(formValues.category, a7, true, bt, coverRules) : getDefaultPrintSize(formValues.category, a7, false, bt, coverRules)) || 'A2';
                                                  const targetPressSheet = targetMat?.press_sheet !== undefined && targetMat?.press_sheet !== '' ? String(targetMat?.press_sheet) : '1';
                                                  const targetPressNum = Number(targetMat?.press_sheet) > 0 ? Number(targetMat?.press_sheet) : 1;
                                                  const isBagCategory = formValues.category === 'Тор' || formValues.category === 'Цаасан тор' || (formValues.size && formValues.size.startsWith('Тор'));
                                                  const parsed = parseMaterial(val);
                                                  const chosenWidth = extractSheetSize(val) || parsed.sizeName || getCoatingWidthFromPrintSize(coatingPrintSize);

                                                  setValue(`materials.${index}.material_name`, val);
                                                  setValue(`materials.${index}.size`, chosenWidth);
                                                  setValue(`materials.${index}.print_size`, coatingPrintSize);
                                                  setValue(`materials.${index}.divide_by`, 1);
                                                  setValue(`materials.${index}.press_sheet`, targetPressSheet);
                                                  const rawBase = Number(targetMat?.base_qty) > 0 ? Number(targetMat?.base_qty) : totalQty;
                                                  const base = isBagCategory ? Math.round(rawBase * targetPressNum) : rawBase;
                                                  setValue(`materials.${index}.base_qty`, base);
                                                  const currentOps = getValues('operations') || [];
                                                  const extra = calculateCoatingMakeready(base, currentOps, `${val} ${formValues.materials?.[index]?.notes || ''}`);
                                                  setValue(`materials.${index}.extra_qty`, extra);
                                                  setValue(`materials.${index}.is_manual_extra`, false as any);
                                                  const tQty = base + extra;
                                                  setValue(`materials.${index}.total_qty`, tQty);
                                                  const coef = getCoatingCoefficient(chosenWidth || coatingPrintSize);
                                                  setValue(`materials.${index}.sheet_qty`, Number((tQty * coef).toFixed(2)));
                                                  setValue(`materials.${index}.unit_cost`, matchingPrice?.unit_cost || 1500);
                                                  const isGloss = val.includes('гялгар') || val.includes('Гялгар');
                                                  const notePrefix = isBagCategory ? 'Торны' : 'Хавтасны';
                                                  setValue(`materials.${index}.notes`, `${notePrefix} ${isGloss ? 'гялгар' : 'матт'} бүрэлт (${chosenWidth} хуулга, коэф: ${coef}, Х.хуудас: ${targetPressSheet})`);
                                                  return;
                                                }
                                              }

                                              // Standard paper material
                                              let printSize = formValues.materials?.[index]?.print_size;
                                              if (!printSize) {
                                                printSize = getDefaultPrintSize(formValues.category, a7, isCover, bt, coverRules);
                                                setValue(`materials.${index}.print_size`, printSize);
                                              }

                                              let divBy = 1;
                                              const sourceSize = sheetSize || 'A0';
                                              const ratio = calculatePaperDivision(sourceSize, printSize);
                                              if (ratio > 0) {
                                                setValue(`materials.${index}.divide_by`, ratio);
                                                divBy = ratio;
                                              }

                                              if (coverLogic) {
                                                divBy = coverLogic.divideBy;
                                                const m4 = coverLogic.pressSheet;
                                                setValue(`materials.${index}.press_sheet`, String(m4));
                                                setValue(`materials.${index}.divide_by`, divBy);
                                                const coverPrintSize = coverLogic.printSize || printSize;
                                                if (coverPrintSize) {
                                                  setValue(`materials.${index}.print_size`, coverPrintSize);
                                                  printSize = coverPrintSize;
                                                }
                                                const base = totalQty > 0 ? (Number(getValues(`materials.${index}.base_qty`)) || totalQty) : 0;
                                                setValue(`materials.${index}.base_qty`, base);
                                                const extra = totalQty === 0 ? 0 : calculateMakeready(base, { category: formValues.category, isCover: true, color: formValues.cover_color });
                                                setValue(`materials.${index}.extra_qty`, extra);
                                                const divs = calculatePaperDivision(coverPrintSize, a7);
                                                const setups = calculateSetups(m4, divs);
                                                const total = totalQty === 0 ? 0 : ((base * m4) + (extra * setups));
                                                setValue(`materials.${index}.total_qty`, total);
                                                setValue(`materials.${index}.sheet_qty`, totalQty === 0 ? 0 : Math.ceil(total / divBy));
                                                return;
                                              } else if (!isCover && isInnerPageMaterial({ material_name: val, notes: formValues.materials?.[index]?.notes, is_cover: false }, formValues.category)) {
                                                const b4 = Number(getValues('total_pages')) || 0;
                                                if (b4 > 0 && printSize && a7) {
                                                  const m4 = calculateInnerPressSheet(b4, printSize, a7);
                                                  setValue(`materials.${index}.press_sheet`, String(m4));
                                                  const base = totalQty > 0 ? (Number(getValues(`materials.${index}.base_qty`)) || totalQty) : 0;
                                                  setValue(`materials.${index}.base_qty`, base);
                                                  const extra = totalQty === 0 ? 0 : calculateMakeready(base, { category: formValues.category, isCover: false, color: formValues.inner_color });
                                                  setValue(`materials.${index}.extra_qty`, extra);
                                                  const divs = calculatePaperDivision(printSize, a7);
                                                  const setups = calculateSetups(m4, divs);
                                                  const total = totalQty === 0 ? 0 : ((base * m4) + (extra * setups));
                                                  setValue(`materials.${index}.total_qty`, total);
                                                  setValue(`materials.${index}.sheet_qty`, totalQty === 0 ? 0 : Math.ceil(total / divBy));
                                                  return;
                                                }
                                              } else if (!isCover && !categoryConfig.has_cover && !categoryConfig.has_pages) {
                                                setValue(`materials.${index}.press_sheet`, '1');
                                                const pDiv = (formValues.category === 'Брошур' || formValues.category === 'Флаер' || formValues.category === 'Хортой маягт')
                                                  ? (calculatePaperDivision(printSize, a7) || 1)
                                                  : 1;
                                                const base = totalQty === 0 ? 0 : Math.ceil(totalQty / pDiv);
                                                setValue(`materials.${index}.base_qty`, base);
                                                const extra = totalQty === 0 ? 0 : calculateMakeready(base, { category: formValues.category, isCover: false, color: formValues.cover_color });
                                                setValue(`materials.${index}.extra_qty`, extra);
                                                const setups = (formValues.category === 'Брошур' || formValues.category === 'Флаер' || formValues.category === 'Хортой маягт') ? calculateSetups(1, pDiv) : 1;
                                                const total = totalQty === 0 ? 0 : ((base * 1) + (extra * setups));
                                                setValue(`materials.${index}.total_qty`, total);
                                                setValue(`materials.${index}.sheet_qty`, totalQty === 0 ? 0 : Math.ceil(total / divBy));
                                                return;
                                              }

                                              const currentTotal = Number(formValues.materials?.[index]?.total_qty) || totalQty;
                                              setValue(`materials.${index}.sheet_qty`, Math.ceil(currentTotal / divBy));
                                            } else {
                                              setValue(`materials.${index}.size`, '');
                                              setValue(`materials.${index}.unit_cost`, 0);
                                            }
                                          }}
                                          placeholder="Хайх..."
                                          isClearable
                                          menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                          menuPosition="fixed"
                                          classNamePrefix="react-select"
                                          styles={{ ...tableSelectStyles, menuPortal: base => ({ ...base, zIndex: 99999 }) }}
                                        />
                                      );
                                    }}
                                  />
                                </div>
                                {!isSpecialMat && aux.type !== 'ctp' && (
                                  <label
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      height: '28px',
                                      padding: '0 6px',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      fontWeight: isCoverRow ? 700 : 500,
                                      cursor: 'pointer',
                                      userSelect: 'none',
                                      whiteSpace: 'nowrap',
                                      border: isCoverRow ? '1px solid #2563eb' : '1px solid #cbd5e1',
                                      backgroundColor: isCoverRow ? '#eff6ff' : '#f8fafc',
                                      color: isCoverRow ? '#1d4ed8' : '#64748b',
                                      outline: 'none',
                                      boxShadow: isCoverRow ? '0 1px 2px rgba(37,99,235,0.08)' : 'none',
                                      transition: 'all 0.15s ease',
                                      flexShrink: 0
                                    }}
                                    title={isCoverRow ? "Хавтасны цаас гэж тооцоолсон (Цуцлах бол дарна уу)" : "Хавтасны цаас болгож тооцоолох"}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isCoverRow}
                                      {...register(`materials.${index}.is_cover`, {
                                        onChange: (e) => {
                                          const isCov = e.target.checked;
                                          setValue(`materials.${index}.is_cover`, isCov);
                                          const bt = getValues('binding_type') || (isCov ? 'Наалттай' : '');
                                          const b4 = Number(getValues('total_pages')) || 0;
                                          const a7 = getA7Size();

                                          let coverLogic = null;
                                          let m4 = Number(getValues(`materials.${index}.press_sheet`)) || 0;
                                          let divBy = Number(getValues(`materials.${index}.divide_by`)) || 1;

                                          const category = getValues('category');
                                          if (isCov) {
                                            setValue(`materials.${index}.notes`, 'Хавтас');
                                            coverLogic = getCoverLogic(a7, bt, coverRules);
                                            if (coverLogic) {
                                              m4 = coverLogic.pressSheet;
                                              divBy = coverLogic.divideBy;
                                              setValue(`materials.${index}.press_sheet`, String(m4));
                                              setValue(`materials.${index}.divide_by`, divBy);
                                              if (coverLogic?.printSize) {
                                                setValue(`materials.${index}.print_size`, coverLogic.printSize);
                                              }
                                            } else {
                                              m4 = 1;
                                              setValue(`materials.${index}.press_sheet`, '1');
                                            }
                                          } else {
                                            setValue(`materials.${index}.notes`, 'Үндсэн материал');
                                            const matRow = {
                                              material_name: getValues(`materials.${index}.material_name`),
                                              notes: 'Үндсэн материал',
                                              is_cover: false
                                            };
                                            const printSize = getValues(`materials.${index}.print_size`) || getDefaultPrintSize(category, a7, false, bt, coverRules);
                                            setValue(`materials.${index}.print_size`, printSize);
                                            if (isInnerPageMaterial(matRow, category)) {
                                              m4 = calculateInnerPressSheet(b4, printSize, a7);
                                              setValue(`materials.${index}.press_sheet`, String(m4));
                                            } else {
                                              m4 = 1;
                                              setValue(`materials.${index}.press_sheet`, '1');
                                            }
                                          }

                                          const totalQ = Number(getValues('total_qty')) || 0;
                                          const base = totalQ > 0 ? (Number(getValues(`materials.${index}.base_qty`)) > 0 ? Number(getValues(`materials.${index}.base_qty`)) : totalQ) : 0;
                                          setValue(`materials.${index}.base_qty`, base);
                                          const curMatName = getValues(`materials.${index}.material_name`) || '';
                                          const extra = totalQ === 0 ? 0 : (curMatName.includes('Бүрэлт') || curMatName.includes('Оосор')
                                            ? (Number(getValues(`materials.${index}.extra_qty`)) || 0)
                                            : calculateMakeready(base, { category: formValues.category, isCover: isCov, color: isCov ? formValues.cover_color : formValues.inner_color }));
                                          setValue(`materials.${index}.extra_qty`, extra);
                                          const currentPrintSize = coverLogic?.printSize || getValues(`materials.${index}.print_size`) || 'A2';
                                          const divs = calculatePaperDivision(currentPrintSize, a7);
                                          const setups = calculateSetups(m4, divs);
                                          const total = totalQ === 0 ? 0 : ((base * m4) + (extra * setups));
                                          setValue(`materials.${index}.total_qty`, total);

                                          if (!evaluateDynamicFormula(index, { is_cover: isCov, press_sheet: m4, divide_by: divBy })) {
                                            setValue(`materials.${index}.sheet_qty`, totalQ === 0 ? 0 : Math.ceil(total / divBy));
                                          }
                                          const updatedCoverMats = getValues('materials') || [];
                                          setValue('materials', updatedCoverMats);
                                          replaceMaterials(updatedCoverMats);
                                        }
                                      })}
                                      style={{ width: '13px', height: '13px', accentColor: '#2563eb', cursor: 'pointer', margin: 0, outline: 'none' }}
                                    />
                                    <span>Хавтас</span>
                                  </label>
                                )}
                              </div>
                            </td>
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '58px' }}>
                                {aux.type === 'ctp' ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#eff6ff',
                                      border: '1px solid #bfdbfe',
                                      borderRadius: '4px',
                                      fontSize: '10.5px',
                                      color: '#1d4ed8',
                                      fontWeight: 600,
                                      padding: '0 2px',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap'
                                    }}
                                    title="CTP хавтангийн формат"
                                  >
                                    🏷️ {formValues.materials?.[index]?.print_size || 'A2'}
                                  </div>
                                ) : isSpecialCoating ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f0fdf4',
                                      border: '1px solid #bbf7d0',
                                      borderRadius: '4px',
                                      fontSize: '10.5px',
                                      color: '#15803d',
                                      fontWeight: 600,
                                      padding: '0 2px',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap'
                                    }}
                                    title={`Хавтасны хэвлэх форматтай синхрон: ${formValues.materials?.[index]?.print_size || 'B3'}`}
                                  >
                                    🏷️ {formValues.materials?.[index]?.print_size || 'B3'}
                                  </div>
                                ) : aux.isNonPrinted ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f8fafc',
                                      border: '1px dashed #cbd5e1',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#94a3b8',
                                      fontWeight: 500
                                    }}
                                    title="Хэвлэх машинд орохгүй, шууд зүсэгдэх туслах материал"
                                  >
                                    —
                                  </div>
                                ) : (
                                  <Controller
                                    name={`materials.${index}.print_size`}
                                    control={control}
                                    render={({ field }) => {
                                      const isQuickPrint = formValues.category === 'Түргэн хэвлэл' || formValues.category === 'Түргэн хэвлэл Konica';
                                      const printSizeOptions = isQuickPrint
                                        ? [
                                          { value: 'А3 (8 гарах)', label: 'А3 (8 гарах)' },
                                          { value: 'А3 (6 гарах)', label: 'А3 (6 гарах)' },
                                          { value: '480х320 (А0-оос 5 гарна)', label: '480х320 (5 гарна)' },
                                          { value: 'А4', label: 'А4' }
                                        ]
                                        : [
                                          { value: 'A1', label: 'A1' },
                                          { value: 'A2', label: 'A2' },
                                          { value: 'A3', label: 'A3' },
                                          { value: 'A4', label: 'A4' },
                                          { value: 'B1', label: 'B1' },
                                          { value: 'B2', label: 'B2' },
                                          { value: 'B3', label: 'B3' },
                                          { value: 'B4', label: 'B4' }
                                        ];

                                      let selectedVal = null;
                                      if (field.value) {
                                        if (isQuickPrint) {
                                          const fv = field.value.toLowerCase();
                                          if (fv.includes('6')) {
                                            selectedVal = { value: 'А3 (6 гарах)', label: 'А3 (6 гарах)' };
                                          } else if (fv.includes('480') || fv.includes('320') || fv.includes('5')) {
                                            selectedVal = { value: '480х320 (А0-оос 5 гарна)', label: '480х320 (5 гарна)' };
                                          } else if (fv.includes('a4') || fv.includes('а4')) {
                                            selectedVal = { value: 'А4', label: 'А4' };
                                          } else {
                                            const div = Number(formValues.materials?.[index]?.divide_by) || 8;
                                            if (div === 6) {
                                              selectedVal = { value: 'А3 (6 гарах)', label: 'А3 (6 гарах)' };
                                            } else {
                                              selectedVal = { value: 'А3 (8 гарах)', label: 'А3 (8 гарах)' };
                                            }
                                          }
                                        } else {
                                          selectedVal = { value: field.value, label: field.value };
                                        }
                                      }

                                      return (
                                        <div style={{ width: '100%', maxWidth: '100%' }} title={isQuickPrint ? 'Түргэн хэвлэлийн формат сонгох' : ''}>
                                          <CreatableSelect
                                            {...field}
                                            options={printSizeOptions}
                                            value={selectedVal}
                                            onChange={(selected: any) => {
                                              if (isSpecialStrap) return;
                                              const val = selected ? selected.value : '';
                                              field.onChange(val);

                                              if (isQuickPrint) {
                                                let qDivBy = 8;
                                                if (val.includes('6')) {
                                                  qDivBy = 6;
                                                } else if (val.includes('480') || val.includes('320') || val.includes('5')) {
                                                  qDivBy = 5;
                                                } else if (val.toLowerCase().includes('a4') || val.toLowerCase().includes('а4')) {
                                                  qDivBy = 16;
                                                } else {
                                                  qDivBy = 8;
                                                }
                                                setValue(`materials.${index}.divide_by`, qDivBy);
                                                setValue(`materials.${index}.press_sheet`, '1');
                                                setValue(`materials.${index}.extra_qty`, 0);
                                                const totalQ = Number(getValues('total_qty')) || 0;
                                                setValue(`materials.${index}.base_qty`, totalQ);
                                                setValue(`materials.${index}.total_qty`, totalQ);
                                                setValue(`materials.${index}.sheet_qty`, Math.ceil(totalQ / qDivBy));
                                                setValue('size', val);
                                                const updatedMats = getValues('materials') || [];
                                                setValue('materials', updatedMats);
                                                replaceMaterials(updatedMats);
                                                return;
                                              }

                                              const sourceSize = formValues.materials?.[index]?.size || '';
                                              const ratio = calculatePaperDivision(sourceSize, val);
                                              const a7Raw = formValues.size || '';
                                              const a7 = a7Raw === 'Custom' ? `${formValues.custom_width}x${formValues.custom_height}` : a7Raw;
                                              const isCover = formValues.materials?.[index]?.is_cover || false;
                                              const bt = formValues.binding_type || '';
                                              const coverLogic = isCover ? getCoverLogic(a7, bt, coverRules) : null;
                                              let m4 = 0;
                                              let divBy = Number(formValues.materials?.[index]?.divide_by) || 1;

                                              if (coverLogic) {
                                                m4 = coverLogic.pressSheet;
                                                divBy = coverLogic.divideBy;
                                                setValue(`materials.${index}.press_sheet`, String(m4));
                                                setValue(`materials.${index}.divide_by`, divBy);
                                              } else {
                                                if (ratio > 0) {
                                                  setValue(`materials.${index}.divide_by`, ratio);
                                                  divBy = ratio;
                                                }
                                                if (isCover) {
                                                  m4 = Number(formValues.materials?.[index]?.press_sheet) || 1;
                                                } else if (isInnerPageMaterial(formValues.materials?.[index], formValues.category)) {
                                                  const b4 = Number(formValues.total_pages) || 0;
                                                  if (val && a7 && b4 > 0) {
                                                    m4 = calculateInnerPressSheet(b4, val, a7);
                                                    setValue(`materials.${index}.press_sheet`, String(m4));
                                                  }
                                                } else {
                                                  m4 = Number(formValues.materials?.[index]?.press_sheet) || 1;
                                                }
                                              }

                                              if (m4 > 0) {
                                                const totalQ = Number(getValues('total_qty')) || 0;
                                                const isDivided = formValues.category === 'Брошур' || formValues.category === 'Флаер' || formValues.category === 'Хортой маягт' || formValues.category === 'Нэрийн хуудас';
                                                const divs = calculatePaperDivision(val || 'A2', a7) || 1;
                                                const base = isDivided ? Math.ceil(totalQ / divs) : (Number(formValues.materials?.[index]?.base_qty) || totalQ);
                                                if (Number(formValues.materials?.[index]?.base_qty) !== base) {
                                                  setValue(`materials.${index}.base_qty`, base);
                                                }
                                                const isCov = isCoverMaterial(formValues.materials?.[index]);
                                                const extra = calculateMakeready(base, { category: formValues.category, isCover: isCov, color: isCov ? formValues.cover_color : formValues.inner_color });
                                                setValue(`materials.${index}.extra_qty`, extra);
                                                const setups = calculateSetups(m4, divs);
                                                const total = (base * m4) + (extra * setups);
                                                setValue(`materials.${index}.total_qty`, total);
                                                if (!evaluateDynamicFormula(index, {})) { setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy)); }
                                              } else if (ratio > 0) {
                                                const total = Number(formValues.materials?.[index]?.total_qty) || 0;
                                                setValue(`materials.${index}.sheet_qty`, Math.ceil(total / ratio));
                                              }

                                              const updatedMats = getValues('materials') || [];
                                              setValue('materials', updatedMats);
                                              replaceMaterials(updatedMats);
                                            }}
                                            isClearable={false}
                                            isDisabled={isSpecialStrap}
                                            placeholder="Формат"
                                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                            menuPosition="fixed"
                                            classNamePrefix="react-select"
                                            styles={printSizeSelectStyles}
                                          />
                                        </div>
                                      );
                                    }}
                                  />
                                )}
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '48px' }}>
                                {aux.type === 'ctp' ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#eff6ff',
                                      border: '1px solid #bfdbfe',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#1d4ed8',
                                      fontWeight: 600
                                    }}
                                    title="Холбогдох хэвлэлийн хуудас"
                                  >
                                    {formValues.materials?.[index]?.press_sheet && formValues.materials?.[index]?.press_sheet !== '1' ? `${formValues.materials?.[index]?.press_sheet} х.х` : '—'}
                                  </div>
                                ) : isSpecialCoating ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f0fdf4',
                                      border: '1px solid #bbf7d0',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#166534',
                                      fontWeight: 600
                                    }}
                                    title="Хавтасны хэвлэлийн хуудастай синхрончлогдсон"
                                  >
                                    {formValues.materials?.[index]?.press_sheet ? `${formValues.materials?.[index]?.press_sheet} х.х` : '1 х.х'}
                                  </div>
                                ) : aux.isNonPrinted ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f1f5f9',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#94a3b8'
                                    }}
                                    title="Хэвлэлийн хуудас тооцохгүй"
                                  >
                                    {aux.type === 'cardboard' || aux.type === 'endpaper_plain' ? '1' : '—'}
                                  </div>
                                ) : (() => {
                                  const isBagCategory = formValues.category === 'Тор' || formValues.category === 'Цаасан тор' || (formValues.size && formValues.size.startsWith('Тор'));
                                  const isInnerMat = isInnerPageMaterial(formValues.materials?.[index], formValues.category);
                                  const canEditPressSheet = !isSpecialMat && (isBagCategory || (!isCoverRow && !isInnerMat));
                                  return (
                                    <input
                                      type="number"
                                      step="any"
                                      style={canEditPressSheet ? { ...inputStyle, textAlign: 'center' } : (isSpecialMat ? { ...disabledStyle, textAlign: 'center' } : { ...inputStyle, backgroundColor: '#f1f5f9', textAlign: 'center' })}
                                      readOnly={!canEditPressSheet}
                                      title={
                                        isCoverRow
                                          ? "Хавтасны хэвлэлийн хуудасны норм (Cover Rules Matrix)"
                                          : isInnerMat
                                            ? `Дотор хуудас: Нийт ${formValues.total_pages || 0} нүүр / (${calculatePaperDivision(formValues.materials?.[index]?.print_size || 'A2', getA7Size())} × 2 нүүр) = ${formValues.materials?.[index]?.press_sheet || 0}`
                                            : (isBagCategory ? "Торон дээр хэвлэлийн хуудсыг гараар бичиж өөрчлөх боломжтой (1, 2 гэх мэт)" : "Хэвлэлийн хуудас")
                                      }
                                      {...register(`materials.${index}.press_sheet`, {
                                        onChange: (e) => {
                                          if (isSpecialMat) return;
                                          const press = Number(e.target.value) || 1;
                                          const totalQ = Number(getValues('total_qty')) || 0;
                                          const base = Number(formValues.materials?.[index]?.base_qty) > 0 ? Number(formValues.materials?.[index]?.base_qty) : totalQ;
                                          if (base > 0 && Number(formValues.materials?.[index]?.base_qty) !== base) {
                                            setValue(`materials.${index}.base_qty`, base);
                                          }
                                          const isCov = isCoverMaterial(formValues.materials?.[index]);
                                          const extra = Number(formValues.materials?.[index]?.extra_qty) || calculateMakeready(base, { category: formValues.category, isCover: isCov, color: isCov ? formValues.cover_color : formValues.inner_color });
                                          setValue(`materials.${index}.extra_qty`, extra);
                                          const a7 = getA7Size();
                                          const divs = calculatePaperDivision(formValues.materials?.[index]?.print_size || 'A2', a7) || 1;
                                          const setups = calculateSetups(press, divs);
                                          const total = (base * press) + (extra * setups);
                                          setValue(`materials.${index}.total_qty`, total);
                                          const divBy = Number(formValues.materials?.[index]?.divide_by) || 1;
                                          if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) {
                                            setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy));
                                          }
                                          const updatedMats = getValues('materials') || [];
                                          setValue('materials', updatedMats);
                                          replaceMaterials(updatedMats);
                                        }
                                      })} />
                                  );
                                })()}
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '68px' }}>
                                <input type="number" style={isSpecialStrap || isSpecialWire || aux.type === 'ctp' ? { ...disabledStyle, textAlign: 'right' } : { ...inputStyle, textAlign: 'right' }} readOnly={isSpecialStrap || isSpecialWire || aux.type === 'ctp'} {...register(`materials.${index}.base_qty`, {
                                  onChange: (e) => {
                                    if (isSpecialStrap || isSpecialWire || aux.type === 'ctp') return;
                                    setValue(`materials.${index}.is_manual_base`, true as any);
                                    if (isSpecialCoating) {
                                      const base = Number(e.target.value) || 0;
                                      const extra = Number(formValues.materials?.[index]?.extra_qty) || 0;
                                      const tQty = base + extra;
                                      setValue(`materials.${index}.total_qty`, tQty);
                                      const m3 = formValues.materials?.[index]?.print_size || 'A3';
                                      let coef = 0.004;
                                      if (m3 === 'A2') coef = 0.006;
                                      else if (m3 === 'B2') coef = 0.007;
                                      else if (m3 === 'A3' || m3 === 'B3') coef = 0.004;
                                      setValue(`materials.${index}.sheet_qty`, Number((tQty * coef).toFixed(2)));
                                      return;
                                    }
                                    const base = Number(e.target.value) || 0;
                                    const extra = Number(formValues.materials?.[index]?.extra_qty) || 0;
                                    const press = Number(formValues.materials?.[index]?.press_sheet) || 1;
                                    const a7 = getA7Size();
                                    const divs = calculatePaperDivision(formValues.materials?.[index]?.print_size || 'A2', a7);
                                    const setups = calculateSetups(press, divs);
                                    const total = (base * press) + (extra * setups);
                                    setValue(`materials.${index}.total_qty`, total);
                                    const divBy = Number(formValues.materials?.[index]?.divide_by) || 1;
                                    if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) { setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy)); }
                                  }
                                })} />
                                {showFractionalHint && (
                                  <div
                                    style={{
                                      fontSize: '9.5px',
                                      color: '#1d4ed8',
                                      fontWeight: 600,
                                      marginTop: '1px',
                                      textAlign: 'center',
                                      whiteSpace: 'nowrap',
                                      backgroundColor: '#eff6ff',
                                      border: '1px solid #dbeafe',
                                      borderRadius: '3px',
                                      padding: '0 2px',
                                      lineHeight: '14px'
                                    }}
                                    title={`Бүтээгдэхүүний тоо: ${curBase.toLocaleString()} × ${curPress} х.х = ${Math.round(curBase * curPress).toLocaleString()} хэвлэгдэх хуудас`}
                                  >
                                    ↳ {Math.round(curBase * curPress).toLocaleString()} хэвлэл
                                  </div>
                                )}
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '58px' }}>
                                <input
                                  type="number"
                                  style={isSpecialStrap || isSpecialWire || aux.type === 'ctp' ? { ...disabledStyle, textAlign: 'right' } : { ...inputStyle, textAlign: 'right' }}
                                  readOnly={isSpecialStrap || isSpecialWire || aux.type === 'ctp'}
                                  min={0}
                                  max={isSpecialCoating ? 500 : undefined}
                                  title={
                                    isSpecialCoating
                                      ? "Бүрэлтийн хадаас (Энгийн: 20/50, Эмбосс: 40/50, Лак: 60)"
                                      : (() => {
                                        const rowMat = formValues.materials?.[index];
                                        const isCov = isCoverMaterial(rowMat);
                                        const col = isCov ? formValues.cover_color : formValues.inner_color;
                                        const isBlack = formValues.category === 'Ном хар'
                                          ? (isCov ? (col === '1+0' || col === '1+1' || col === '0+1') : true)
                                          : (col === '1+1' || col === '1+0' || col === '0+1');
                                        return `Машины хадаас (${isBlack ? 'Хар хэвлэл' : 'Өнгөт хэвлэл'})`;
                                      })()
                                  }
                                  {...register(`materials.${index}.extra_qty`, {
                                    onChange: (e) => {
                                      if (isSpecialStrap || isSpecialWire || aux.type === 'ctp') return;
                                      if (isSpecialCoating) {
                                        let extra = Number(e.target.value) || 0;
                                        if (extra < 0) {
                                          extra = 0;
                                          setValue(`materials.${index}.extra_qty`, 0);
                                        }
                                        setValue(`materials.${index}.is_manual_extra`, true as any);
                                        const base = Number(formValues.materials?.[index]?.base_qty) || Number(formValues.total_qty) || 0;
                                        const tQty = base + extra;
                                        setValue(`materials.${index}.total_qty`, tQty);
                                        const m3 = formValues.materials?.[index]?.print_size || 'A3';
                                        let coef = 0.004;
                                        if (m3 === 'A2') coef = 0.006;
                                        else if (m3 === 'B2') coef = 0.007;
                                        else if (m3 === 'A3' || m3 === 'B3') coef = 0.004;
                                        setValue(`materials.${index}.sheet_qty`, Number((tQty * coef).toFixed(2)));
                                        return;
                                      }
                                      const extra = Number(e.target.value) || 0;
                                      setValue(`materials.${index}.is_manual_extra`, true as any);
                                      const totalQ = Number(getValues('total_qty')) || 0;
                                      const base = Number(formValues.materials?.[index]?.base_qty) > 0 ? Number(formValues.materials?.[index]?.base_qty) : totalQ;
                                      if (base > 0 && Number(formValues.materials?.[index]?.base_qty) !== base) {
                                        setValue(`materials.${index}.base_qty`, base);
                                      }
                                      const press = Number(formValues.materials?.[index]?.press_sheet) || 1;
                                      const a7 = getA7Size();
                                      const divs = calculatePaperDivision(formValues.materials?.[index]?.print_size || 'A2', a7);
                                      const setups = calculateSetups(press, divs);
                                      const total = (base * press) + (extra * setups);
                                      setValue(`materials.${index}.total_qty`, total);
                                      const divBy = Number(formValues.materials?.[index]?.divide_by) || 1;
                                      if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) { setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy)); }
                                    }
                                  })} />
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '70px' }}>
                                <input type="number" style={{ ...inputStyle, backgroundColor: '#f8fafc', textAlign: 'right' }} readOnly {...register(`materials.${index}.total_qty`)} />
                                {showFractionalHint && (
                                  <div
                                    style={{
                                      fontSize: '9.5px',
                                      color: '#15803d',
                                      fontWeight: 600,
                                      marginTop: '1px',
                                      textAlign: 'center',
                                      whiteSpace: 'nowrap',
                                      backgroundColor: '#f0fdf4',
                                      border: '1px solid #dcfce7',
                                      borderRadius: '3px',
                                      padding: '0 2px',
                                      lineHeight: '14px'
                                    }}
                                    title={`Нийт хэвлэх: ${Math.round(curBase * curPress).toLocaleString()} (Үндсэн хэвлэл) + ${curExtra} (Хадаас) = ${curTotal.toLocaleString()}`}
                                  >
                                    ↳ {Math.round(curBase * curPress).toLocaleString()} + {curExtra}
                                  </div>
                                )}
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '50px' }}>
                                {aux.type === 'ctp' ? (
                                  <input type="number" style={{ ...disabledStyle, textAlign: 'center' }} readOnly value={1} />
                                ) : isSpecialCoating ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f8fafc',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#94a3b8',
                                      fontWeight: 500
                                    }}
                                    title="Бүрэлтэнд цаасны хуваалт тооцохгүй (Метрээр хэмжигдэнэ)"
                                  >
                                    — (Хуваалтгүй)
                                  </div>
                                ) : isSpecialWire ? (
                                  <div
                                    style={{
                                      height: '28px',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      backgroundColor: '#f8fafc',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      color: '#94a3b8',
                                      fontWeight: 500
                                    }}
                                    title="Спираль нуруунд хуваалт тооцохгүй"
                                  >
                                    —
                                  </div>
                                ) : (
                                  <input type="number" style={isSpecialMat ? { ...disabledStyle, textAlign: 'center' } : { ...inputStyle, textAlign: 'center' }} readOnly={isSpecialMat} {...register(`materials.${index}.divide_by`, {
                                    onChange: (e) => {
                                      if (isSpecialMat) return;
                                      const divBy = Number(e.target.value) || 1;
                                      const total = Number(formValues.materials?.[index]?.total_qty) || 0;
                                      if (divBy > 0) if (!evaluateDynamicFormula(index, (e && e.target && e.target.name) ? { [e.target.name.split('.').pop()]: e.target.value } : {})) { setValue(`materials.${index}.sheet_qty`, Math.ceil(total / divBy)); }
                                    }
                                  })} />
                                )}
                              </td>
                            )}
                            {isExpandedMaterial && (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: '68px' }}>
                                <input type="number" step="any" style={{ ...inputStyle, textAlign: 'right' }} {...register(`materials.${index}.sheet_qty`)} />
                                {isPrintedPaper && curDiv > 1 && (
                                  <div
                                    style={{
                                      fontSize: '9.5px',
                                      color: '#475569',
                                      fontWeight: 500,
                                      marginTop: '1px',
                                      textAlign: 'center',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      backgroundColor: '#f8fafc',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '3px',
                                      padding: '0 2px',
                                      lineHeight: '14px'
                                    }}
                                    title={`Том цаас: ${curTotal.toLocaleString()} / ${curDiv} хуваалт = ${curSheet} ш`}
                                  >
                                    ↳ {curTotal} / {curDiv}
                                  </div>
                                )}
                                {isSpecialWire && (
                                  <div
                                    style={{
                                      fontSize: '9.5px',
                                      color: '#0369a1',
                                      fontWeight: 500,
                                      marginTop: '1px',
                                      textAlign: 'center',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      backgroundColor: '#f0f9ff',
                                      border: '1px solid #bae6fd',
                                      borderRadius: '3px',
                                      padding: '0 2px',
                                      lineHeight: '14px'
                                    }}
                                    title={`Спираль нуруу: ${curSheet} loop`}
                                  >
                                    ↳ {getSpiralLoops(getA7Size())} нүхтэй
                                  </div>
                                )}
                                {isSpecialCoating && (
                                  <div
                                    style={{
                                      fontSize: '9.5px',
                                      color: '#166534',
                                      fontWeight: 500,
                                      marginTop: '1px',
                                      textAlign: 'center',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      backgroundColor: '#f0fdf4',
                                      border: '1px solid #dcfce7',
                                      borderRadius: '3px',
                                      padding: '0 2px',
                                      lineHeight: '14px'
                                    }}
                                    title={`Хуулга: ${curTotal} × ${getCoatingCoefficient(formValues.materials?.[index]?.size || formValues.materials?.[index]?.print_size)} коэф = ${curSheet} метр`}
                                  >
                                    ↳ {curTotal} × {getCoatingCoefficient(formValues.materials?.[index]?.size || formValues.materials?.[index]?.print_size)}м
                                  </div>
                                )}
                              </td>
                            )}
                            <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', width: !isExpandedMaterial ? '13%' : '68px' }}>
                              <input type="number" step="any" style={{ ...inputStyle, textAlign: 'right' }} {...register(`materials.${index}.unit_cost`)} />
                            </td>
                            {isExpandedMaterial ? (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', textAlign: 'right', fontWeight: 'bold', color: '#0f172a', width: '84px', fontSize: '11px' }}>
                                {tCost.toLocaleString()}
                              </td>
                            ) : (
                              <td style={{ padding: '0.2rem 0.15rem', borderRight: '1px solid #e2e8f0', verticalAlign: 'middle', textAlign: 'right', fontWeight: 'bold', color: '#0f172a', width: '17%', fontSize: '11.5px' }}>
                                {tCost.toLocaleString()}
                              </td>
                            )}
                            <td style={{ padding: '0.2rem 0.25rem', verticalAlign: 'middle', width: !isExpandedMaterial ? '18%' : undefined }}>
                              <input style={{ ...inputStyle, width: '100%' }} {...register(`materials.${index}.notes`)} placeholder="Тэмдэглэл..." />
                            </td>
                            <td style={{ padding: '0.2rem', verticalAlign: 'middle', textAlign: 'center', width: '30px' }}>
                              <button type="button" onClick={() => removeMaterial(index)} style={{ width: '22px', height: '22px', borderRadius: '4px', backgroundColor: '#ef4444', color: 'white', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '11px', padding: 0 }} title="Устгах">✕</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => {
                        const a7 = getA7Size();
                        const defPrintSize = getDefaultPrintSize(formValues.category, a7, false, formValues.binding_type, coverRules);
                        const defRatio = calculatePaperDivision('A0', defPrintSize) || 4;
                        const currentMats = getValues('materials') || [];
                        const nonCtpMats = currentMats.filter((m: any) => getMaterialType(m.material_name, m.notes).type !== 'ctp');
                        const ctpMats = currentMats.filter((m: any) => getMaterialType(m.material_name, m.notes).type === 'ctp');
                        const catConfig = productCategories.find((c: any) => c.name === formValues.category);
                        const defPress = (!catConfig?.has_cover && !catConfig?.has_pages) ? '1' : '';
                        const newRow = {
                          material_name: '',
                          size: 'A0',
                          print_size: defPrintSize,
                          press_sheet: defPress,
                          base_qty: Number(getValues('total_qty')) || 0,
                          extra_qty: 0,
                          total_qty: 0,
                          divide_by: defRatio,
                          sheet_qty: 0,
                          unit_cost: 0,
                          notes: ''
                        };
                        const updated = [...nonCtpMats, newRow, ...ctpMats];
                        setValue('materials', updated);
                        replaceMaterials(updated);
                      }}
                      className="btn btn-outline"
                    >
                      + Материал нэмэх
                    </button>
                    {(formValues.binding_type === 'Хатуу хавтастай' || formValues.binding_type === 'Хөндлөн хатуу хавтастай') && (
                      <button
                        type="button"
                        onClick={() => handleAddHardcoverAuxiliary()}
                        className="btn btn-primary"
                        style={{
                          background: '#0284c7',
                          borderColor: '#0284c7',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          opacity: 1
                        }}
                        title={isHardcoverCalculated ? "Хатуу хавтасны туслах материалуудыг шинэчлэх" : "Картон, Форзац, Капитал тууз, Хавчуурга тууз болон Хатуу хавтас угсралтын ажиллагааг автоматаар бодох"}
                      >
                        {isHardcoverCalculated ? '✓ Хатуу хавтас шинэчлэх' : '✨ Хатуу хавтасны туслах материал бодох'}
                      </button>
                    )}
                    {(formValues.binding_type === 'Супер хавтастай' || formValues.has_super_cover) && (
                      <button
                        type="button"
                        onClick={() => handleAddSuperCoverAuxiliary()}
                        className="btn btn-primary"
                        style={{
                          background: '#7c3aed',
                          borderColor: '#7c3aed',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          opacity: 1
                        }}
                        title={isSuperCoverCalculated ? "Супер хавтасны материалуудыг шинэчлэх" : "Супер хавтас 250гр болон 157гр форзац, угсрах ажиллагааг нэмэх"}
                      >
                        {isSuperCoverCalculated ? '✓ Супер хавтас шинэчлэх' : '🧥 Супер хавтасны материал бодох'}
                      </button>
                    )}
                  </div>

                  {/* Quick View Mode Switcher at Table Bottom */}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#64748b' }}>
                    <span>Харагдац:</span>
                    <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '2px', borderRadius: '5px', border: '1px solid #e2e8f0' }}>
                      <button
                        type="button"
                        onClick={() => setIsExpandedMaterial(false)}
                        style={{
                          padding: '2px 8px',
                          fontSize: '11px',
                          fontWeight: !isExpandedMaterial ? 700 : 500,
                          color: !isExpandedMaterial ? '#0f172a' : '#64748b',
                          background: !isExpandedMaterial ? '#ffffff' : 'transparent',
                          border: 'none',
                          borderRadius: '3px',
                          cursor: 'pointer',
                          boxShadow: !isExpandedMaterial ? '0 1px 2px rgba(0,0,0,0.05)' : 'none'
                        }}
                      >
                        📄 Хураангуй
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsExpandedMaterial(true)}
                        style={{
                          padding: '2px 8px',
                          fontSize: '11px',
                          fontWeight: isExpandedMaterial ? 700 : 500,
                          color: isExpandedMaterial ? '#0284c7' : '#64748b',
                          background: isExpandedMaterial ? '#ffffff' : 'transparent',
                          border: 'none',
                          borderRadius: '3px',
                          cursor: 'pointer',
                          boxShadow: isExpandedMaterial ? '0 1px 2px rgba(0,0,0,0.05)' : 'none'
                        }}
                      >
                        🔬 Дэлгэрэнгүй бодолт
                      </button>
                    </div>
                  </div>
                </div>
              </SectionCard>

              {/* 7. Үйлдвэрлэлийн технологийн ажиллагаа ба зааварчилгаа */}
              <SectionCard
                id="sec7"
                step="7"
                title="7. Үйлдвэрлэлийн технологийн ажиллагаа ба зааварчилгаа"
                sub="(Анхдагчаар 0₮ өртөгтэй цехийн технологийн зааварчилгаа болж явна. Өртөг тооцоонд оруулах бол Нэгж өртгийг бичнэ)"
                theme="amber"
                icon="🏭"
              >

                <div style={{ marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <button type="button" onClick={() => setShowOperationsModal(true)} className="btn btn-primary" style={{ padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg> Нэмэлт ажиллагаа / Заавар сонгох
                  </button>
                  <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', fontSize: '0.85rem' }}>
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', padding: '0.35rem 0.8rem', borderRadius: '6px', fontWeight: 600 }}>
                      💵 Нийт ажиллагааны өртөг: <strong>{prices.totalOperationCost.toLocaleString()} ₮</strong>
                    </div>
                  </div>
                </div>

                {opFields.length === 0 ? (
                  <div style={{ padding: '1.75rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    Одоогоор ажиллагаа сонгогдоогүй байна. Дээрх "Нэмэлт ажиллагаа / Заавар сонгох" товчоор нэмнэ үү.
                  </div>
                ) : (
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden', background: '#fff' }}>
                    <div className="table-responsive">
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #cbd5e1' }}>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'left', color: '#475569', width: '135px' }}>Дамжлага</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'left', color: '#475569' }}>Ажиллагааны нэр</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'center', color: '#475569', width: '130px' }}>Тоо хэмжээ</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'right', color: '#475569', width: '175px' }}>Нэгж өртөг</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'center', color: '#475569', width: '110px' }}>Ашгийн үе шат</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'right', color: '#475569', width: '125px' }}>Нийт өртөг</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'left', color: '#475569' }}>Цехийн зааварчилгаа / Тайлбар</th>
                            <th style={{ padding: '0.55rem 0.6rem', textAlign: 'center', color: '#475569', width: '50px' }}>Устгах</th>
                          </tr>
                        </thead>
                        <tbody>
                          {opFields.map((field, index) => {
                            const o = formValues.operations?.[index];
                            const rawUnitCost = Number(o?.unit_cost) || 0;
                            const isPricing = rawUnitCost > 0;
                            const tCost = (Number(o?.qty) || 0) * rawUnitCost;
                            const mp = masterPrices.find(p => p.item_name === o?.operation_name);
                            const mpFormula = mp?.formula?.expression;
                            const suggestedPrice = mp?.unit_cost && mp.unit_cost > 0 ? mp.unit_cost : 0;
                            const inputStyle = tableInputStyle;

                            return (
                              <tr key={field.id} style={{ borderBottom: '1px solid #e2e8f0', background: isPricing ? '#fcfdfc' : '#fff' }}>
                                {/* 1. Production Stage */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle' }}>
                                  <select
                                    value={o?.production_stage || 'POST_PRESS'}
                                    onChange={e => setValue(`operations.${index}.production_stage`, e.target.value)}
                                    style={{ height: '28px', padding: '0 4px', fontSize: '0.78rem', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff', width: '100%' }}
                                  >
                                    {PRODUCTION_STAGES.map(s => (
                                      <option key={s.id} value={s.id}>{s.icon} {s.label}</option>
                                    ))}
                                  </select>
                                </td>

                                {/* 2. Operation Name */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle', fontWeight: 600, color: '#1e293b' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    <span>{o?.operation_name}</span>
                                    {mpFormula && (
                                      <CalculationHelpBadge
                                        title="Динамик томьёо"
                                        formula={mpFormula}
                                        liveCalculation={`Үр дүн: ${o?.qty || 0}`}
                                        details={["Мастер үнийн сангийн томьёогоор бодогдож байна."]}
                                      />
                                    )}
                                  </div>
                                  <input type="hidden" {...register(`operations.${index}.operation_name`)} />
                                  <input type="hidden" {...register(`operations.${index}.is_pricing`)} value={isPricing ? "true" : "false"} />
                                </td>

                                {/* 3. Quantity */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'center' }}>
                                    <input
                                      type="number"
                                      step="any"
                                      style={{
                                        ...inputStyle,
                                        width: '85px',
                                        backgroundColor: (!mpFormula || o?.is_manual) ? '#fff' : '#f1f5f9',
                                        color: (!mpFormula || o?.is_manual) ? '#000' : '#475569',
                                        cursor: (!mpFormula || o?.is_manual) ? 'text' : 'not-allowed'
                                      }}
                                      readOnly={!!mpFormula && !o?.is_manual}
                                      {...register(`operations.${index}.qty`)}
                                    />
                                    {mpFormula && (
                                      <button
                                        type="button"
                                        title={o?.is_manual ? "Гараар засаж байна" : "Автоматаар бодогдож байна"}
                                        onClick={() => setValue(`operations.${index}.is_manual`, !o?.is_manual)}
                                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '0.9rem', opacity: o?.is_manual ? 1 : 0.6 }}
                                      >
                                        {o?.is_manual ? '🔓' : '🔒'}
                                      </button>
                                    )}
                                  </div>
                                </td>

                                {/* 4. Unit Cost */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle', textAlign: 'right' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                                    <input
                                      type="number"
                                      step="any"
                                      placeholder="0"
                                      style={{
                                        ...inputStyle,
                                        width: '85px',
                                        textAlign: 'right',
                                        borderColor: isPricing ? '#86efac' : '#cbd5e1',
                                        background: isPricing ? '#f0fdf4' : '#fff',
                                        fontWeight: isPricing ? 700 : 400,
                                        color: isPricing ? '#166534' : '#475569'
                                      }}
                                      {...register(`operations.${index}.unit_cost`, {
                                        onChange: (e) => {
                                          const val = Number(e.target.value) || 0;
                                          setValue(`operations.${index}.is_pricing`, val > 0);
                                        }
                                      })}
                                    />
                                    {suggestedPrice > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setValue(`operations.${index}.unit_cost`, suggestedPrice);
                                          setValue(`operations.${index}.is_pricing`, true);
                                        }}
                                        title={`Мастер сангийн жишиг үнэ (${suggestedPrice.toLocaleString()}₮) оруулах`}
                                        style={{
                                          background: '#f8fafc',
                                          border: '1px solid #cbd5e1',
                                          borderRadius: '4px',
                                          padding: '2px 5px',
                                          fontSize: '0.7rem',
                                          cursor: 'pointer',
                                          color: '#64748b',
                                          whiteSpace: 'nowrap',
                                          lineHeight: 1.2
                                        }}
                                      >
                                        💡 {suggestedPrice >= 1000 ? `${suggestedPrice / 1000}к` : suggestedPrice}₮
                                      </button>
                                    )}
                                  </div>
                                </td>

                                {/* 5. Profit Phase Badge */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle', textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setValue(`operations.${index}.is_post_profit`, !o?.is_post_profit);
                                    }}
                                    title="Дарж ашгийн тооцооллын үе шатыг солих (Ашгийн өмнөх <-> Ашгийн дараах)"
                                    style={{
                                      padding: '3px 8px',
                                      borderRadius: '12px',
                                      border: o?.is_post_profit ? '1px solid #93c5fd' : '1px solid #86efac',
                                      background: o?.is_post_profit ? '#eff6ff' : '#f0fdf4',
                                      color: o?.is_post_profit ? '#1d4ed8' : '#15803d',
                                      fontSize: '0.72rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      whiteSpace: 'nowrap',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px'
                                    }}
                                  >
                                    <span>{o?.is_post_profit ? '🔵 Дараах (+)' : '🟢 Өмнөх (×)'}</span>
                                    <span style={{ fontSize: '0.65rem', opacity: 0.6 }}>⇄</span>
                                  </button>
                                  <input type="hidden" {...register(`operations.${index}.is_post_profit`)} />
                                </td>

                                {/* 6. Total Cost */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle', textAlign: 'right' }}>
                                  {isPricing ? (
                                    <span style={{ fontWeight: 700, color: '#166534' }}>
                                      {tCost.toLocaleString()} ₮
                                    </span>
                                  ) : (
                                    <span style={{ color: '#64748b', fontSize: '0.78rem', background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
                                      0 ₮ (Заавар)
                                    </span>
                                  )}
                                </td>

                                {/* 6. Notes / Technical instruction */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle' }}>
                                  <input
                                    style={{ ...inputStyle, width: '100%' }}
                                    {...register(`operations.${index}.notes`)}
                                    placeholder="Цехийн ажилтанд зориулсан заавар / тэмдэглэл..."
                                  />
                                </td>

                                {/* 7. Action: Delete */}
                                <td style={{ padding: '0.4rem 0.6rem', verticalAlign: 'middle', textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    onClick={() => removeOp(index)}
                                    title="Устгах"
                                    style={{ background: '#fee2e2', border: 'none', borderRadius: '4px', color: '#b91c1c', padding: '4px 8px', cursor: 'pointer', fontSize: '0.8rem' }}
                                  >
                                    ✕
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </SectionCard>

              {/* 8. Гадуур ажил */}
              <SectionCard id="sec8" step="8" title="8. Гадуур ажил" theme="rose" icon="🚚">

                {outFields.map((field, index) => {
                  const out = formValues.outsourced?.[index];
                  const tCost = (out?.qty || 0) * (out?.unit_cost || 0);
                  return (
                    <div key={field.id} className="row-item">
                      <div className="erp-field" style={{ flex: 1 }}>
                        <label title="[A4]">Ажлын нэр</label>
                        <Controller
                          name={`outsourced.${index}.job_name`}
                          control={control}
                          render={({ field }) => {
                            const defaultOutsourcedJobs = [
                              'Клише даралт',
                              'Клише хэв',
                              'Эмбосс даралт',
                              'Эмбосс хэв',
                              'Тор хийх',
                              'Хэв хийх',
                              'Хэв даралт'
                            ];
                            const dbJobValues = (groupedConstants['OUTSOURCED_JOB'] || []).map((c: any) => c.value);
                            const combinedJobs = Array.from(new Set([...defaultOutsourcedJobs, ...dbJobValues]));
                            const jobOptions = combinedJobs.map((val: string) => ({ value: val, label: val }));
                            return (
                              <CreatableSelect
                                {...field}
                                options={jobOptions}
                                onChange={(selected: any) => field.onChange(selected ? selected.value : '')}
                                value={field.value ? { value: field.value, label: field.value } : null}
                                placeholder="Сонгох эсвэл бичих..."
                                isClearable
                                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                menuPosition="fixed"
                                classNamePrefix="react-select"
                                styles={compactSelectStyles}
                              />
                            );
                          }}
                        />
                      </div>
                      <div className="erp-field" style={{ flex: 1 }}>
                        <label>Гүйцэтгэгч</label>
                        <Controller
                          name={`outsourced.${index}.contractor_name` as any}
                          control={control}
                          render={({ field }) => {
                            const contractorOptions = groupedConstants['OUTSOURCED_CONTRACTOR']?.map((c: any) => ({ value: c.value, label: c.value })) || [];
                            return (
                              <CreatableSelect
                                {...field}
                                options={contractorOptions}
                                onChange={(selected: any) => field.onChange(selected ? selected.value : '')}
                                value={field.value ? { value: field.value, label: field.value } : null}
                                placeholder="Сонгох эсвэл бичих..."
                                isClearable
                                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                menuPosition="fixed"
                                classNamePrefix="react-select"
                                styles={compactSelectStyles}
                              />
                            );
                          }}
                        />
                      </div>
                      <div className="erp-field"><label>Тоо</label><input type="number" step="any" {...register(`outsourced.${index}.qty`)} /></div>
                      <div className="erp-field"><label title="[X3]">Нэгж өртөг</label><input type="number" step="any" {...register(`outsourced.${index}.unit_cost`)} /></div>
                      <div className="erp-field" style={{ width: '100px' }}><label title="[X4]">Нийт өртөг</label><div style={{ padding: '0 8px', background: '#e2e8f0', borderRadius: '4px', height: '34px', fontSize: '12.8px', display: 'flex', alignItems: 'center' }}>{tCost.toLocaleString()}</div></div>
                      <div className="erp-field" style={{ flex: 1 }}><label title="[X5]">Тэмдэглэл</label><input {...register(`outsourced.${index}.notes`)} /></div>
                      <button type="button" onClick={() => removeOut(index)} className="btn btn-danger" style={{ height: '34px', padding: '0 10px' }}>X</button>
                    </div>
                  )
                })}
                <button type="button" onClick={() => appendOut({ job_name: '', contractor_name: '', qty: 0, unit_cost: 0, notes: '' })} className="btn btn-outline">+ Гадуур ажил нэмэх</button>
              </SectionCard>

            </div> {/* End of erp-calc-col */}

            <div className="erp-rail-col" id="rail-summary">
              <div className="summary-card">
                <div className="summary-top">
                  <div className="lbl">Нийт үнэ (харилцагчид)</div>
                  <div className="big"><span className="cur">₮</span><span id="totalPriceOut">{prices.finalPrice.toLocaleString()}</span></div>
                  <div className="margin-badge">📈 Ашиг {formValues.profit_margin || 2.3} {formValues.has_vat ? '• НӨАТ-тай' : ''}</div>
                </div>

                <div className="summary-body">
                  {/* Sales Person Badge */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', marginBottom: '10px', fontSize: '12px' }}>
                    <span style={{ color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>👤 Борлуулагч:</span>
                    <span style={{ fontWeight: 600, color: '#0f172a' }}>{formValues.sales_person_name || user?.full_name || user?.name || 'Бүртгэгдээгүй'}</span>
                    <input type="hidden" {...register("sales_person_name")} />
                  </div>

                  <div className="stat-grid">
                    <div className="stat"><div className="l">Материалын өртөг</div><div className="v">{prices.totalMaterialCost.toLocaleString()} ₮</div></div>
                    <div className="stat"><div className="l">Ажиллагааны өртөг</div><div className="v">{prices.totalOperationCost.toLocaleString()} ₮</div></div>
                    <div className="stat"><div className="l">Нийт бодит өртөг</div><div className="v">{prices.factoryTotalCost.toLocaleString()} ₮</div></div>
                    <div className="stat profit"><div className="l">Цэвэр ашиг</div><div className="v">{(prices.finalPrice - prices.factoryTotalCost).toLocaleString()} ₮</div></div>
                  </div>

                  {/* Pre & Post Profit Cost Breakdown */}
                  <div style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    margin: '8px 0',
                    fontSize: '11.5px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: '#166534', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                        🟢 Ашгийн өмнөх суурь:
                      </span>
                      <span style={{ fontWeight: 700, color: '#166534' }}>
                        {prices.preProfitBaseCost.toLocaleString()} ₮
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: '#1d4ed8', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                        🔵 Ашгийн дараах өртөг:
                      </span>
                      <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {prices.postProfitTotalCost.toLocaleString()} ₮
                      </span>
                    </div>
                    {prices.totalOutsourcedCost > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10.5px', color: '#64748b', paddingLeft: '8px' }}>
                        <span>🚚 Үүнээс гадуур ажил:</span>
                        <span style={{ fontWeight: 600, color: '#0f172a' }}>{prices.totalOutsourcedCost.toLocaleString()} ₮</span>
                      </div>
                    )}
                    <div style={{
                      fontSize: '10px',
                      color: '#64748b',
                      background: '#ffffff',
                      padding: '3px 6px',
                      borderRadius: '4px',
                      border: '1px dashed #cbd5e1',
                      marginTop: '2px',
                      textAlign: 'center'
                    }}>
                      Томьёо: ({prices.preProfitBaseCost.toLocaleString()} ₮ × {formValues.profit_margin || 2.3}) + {prices.postProfitTotalCost.toLocaleString()} ₮
                    </div>
                  </div>

                  <div className="row-line">
                    <span className="l">Нэгжийн өртөг:</span>
                    <span className="v" style={{ fontWeight: 700 }}>{prices.unitCost.toLocaleString()} ₮</span>
                  </div>
                  <div className="erp-field-inline">
                    <label>Ашиг (үржигч)</label>
                    <div className="erp-mini-input"><input type="number" step="0.01" placeholder="2.3" {...register("profit_margin")} /></div>
                  </div>
                  <div className="erp-field-inline" style={{ alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <label style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>Нэгжийн үнэ</span>
                        {prices.isManualUnitPrice ? (
                          <span style={{ fontSize: '10px', background: '#fef3c7', color: '#92400e', padding: '1px 5px', borderRadius: '3px', fontWeight: 600 }}>
                            ✏️ Гараар
                          </span>
                        ) : (
                          <span style={{ fontSize: '10px', background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '3px', fontWeight: 600 }}>
                            ⚡ Автомат
                          </span>
                        )}
                      </label>
                      {prices.isManualUnitPrice && (
                        <button
                          type="button"
                          onClick={() => setValue("manual_unit_price", null as any)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: '#2563eb',
                            fontSize: '11px',
                            cursor: 'pointer',
                            textAlign: 'left',
                            textDecoration: 'underline'
                          }}
                          title="Автомат томьёоны үнэ рүү буцаах"
                        >
                          🔄 Автомат руу буцах ({(prices.baseAutoUnitPrice || prices.autoUnitPrice).toLocaleString()} ₮)
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                      <div className="erp-mini-input" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          placeholder={String(prices.baseAutoUnitPrice || prices.autoUnitPrice)}
                          value={formValues.manual_unit_price !== undefined && formValues.manual_unit_price !== null ? formValues.manual_unit_price : ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '') {
                              setValue("manual_unit_price", null as any);
                            } else {
                              setValue("manual_unit_price", Math.round(Number(val)));
                            }
                          }}
                          style={{
                            fontWeight: 700,
                            color: prices.isManualUnitPrice ? '#b45309' : '#0f172a',
                            background: prices.isManualUnitPrice ? '#fffbeb' : '#ffffff',
                            borderColor: prices.isManualUnitPrice ? '#f59e0b' : '#cbd5e1'
                          }}
                          title={prices.isManualUnitPrice ? "Гараар оруулсан нэгжийн суурь үнэ (НӨАТ-гүй)" : `Автомат тооцоолсон нэгжийн суурь үнэ: ${(prices.baseAutoUnitPrice || prices.autoUnitPrice).toLocaleString()} ₮`}
                        />
                        <span style={{ fontSize: '11px', color: '#64748b' }}>₮</span>
                      </div>
                      {formValues.has_vat && (
                        <div style={{ fontSize: '10.5px', color: '#0284c7', fontWeight: 600 }}>
                          НӨАТ-тай нэгж: {prices.unitPrice.toLocaleString()} ₮
                        </div>
                      )}
                      {isQuickPrint && activeKonicaTariff && (
                        <div style={{ marginTop: '3px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ color: '#0284c7', fontWeight: 600 }}>
                            ⚡ Тариф: {activeKonicaTariff.unitPrice.toLocaleString()} ₮
                          </span>
                          {formValues.manual_unit_price !== activeKonicaTariff.unitPrice && (
                            <button
                              type="button"
                              onClick={() => setValue('manual_unit_price', activeKonicaTariff.unitPrice)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                color: '#0284c7',
                                fontSize: '11px',
                                cursor: 'pointer',
                                textDecoration: 'underline'
                              }}
                            >
                              Тарифт буцах
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* НӨАТ тооцох switch */}
                  <div className="erp-field-inline" style={{ marginTop: '8px', marginBottom: '8px', padding: '6px 10px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <label style={{ margin: 0, fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <span>🏛️ НӨАТ тооцох (10%)</span>
                    </label>
                    <label className="switch" style={{ margin: 0 }}>
                      <input type="checkbox" {...register("has_vat")} />
                      <span className="track"></span>
                    </label>
                  </div>
                  {formValues.has_vat && (
                    <div style={{ fontSize: '11.5px', color: '#64748b', display: 'flex', flexDirection: 'column', gap: '3px', padding: '0 4px 6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Цэвэр үнэ (НӨАТ-гүй):</span>
                        <span style={{ fontWeight: 600, color: '#334155' }}>{prices.netPrice.toLocaleString()} ₮</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>НӨАТ (10%):</span>
                        <span style={{ fontWeight: 600, color: '#0284c7' }}>{(prices.finalPrice - prices.netPrice).toLocaleString()} ₮</span>
                      </div>
                    </div>
                  )}

                  <div className="summary-sub" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span>💳 Төлбөрийн нөхцөл & Хуваарилалт</span>
                    <span style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 'normal' }}>
                      Нийт: <strong style={{ color: 'var(--text-main)' }}>{prices.finalPrice.toLocaleString()} ₮</strong>
                    </span>
                  </div>

                  {/* Түргэн сонголтын товчнууд (Presets) */}
                  <div style={{ display: 'flex', gap: '4px', marginBottom: '10px' }}>
                    {[
                      { label: '50% (Стандарт)', val: 50 },
                      { label: '100% (Бүрэн)', val: 100 },
                      { label: '70%', val: 70 },
                      { label: '30%', val: 30 },
                      { label: '0% (Зээл)', val: 0 },
                      { label: '🤝 Бартер', val: 100, method: 'Бартер', orderType: 'BARTER' },
                      { label: '🎁 Хандив', val: 100, method: 'Хандив', orderType: 'DONATION' }
                    ].map((p: any) => {
                      const isActive = p.orderType
                        ? (formValues.order_type === p.orderType || formValues.payment_method_1 === p.method)
                        : (Number(formValues.payment_percent_1) === p.val && formValues.order_type !== 'BARTER' && formValues.order_type !== 'DONATION');
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setValue('payment_percent_1', p.val);
                            setValue('payment_percent_2', 100 - p.val);
                            if (p.method) {
                              setValue('payment_method_1', p.method);
                            }
                            if (p.orderType) {
                              setValue('order_type', p.orderType);
                            } else if (formValues.order_type === 'BARTER' || formValues.order_type === 'DONATION') {
                              setValue('order_type', 'STANDARD');
                              if (formValues.payment_method_1 === 'Бартер' || formValues.payment_method_1 === 'Хандив') {
                                setValue('payment_method_1', 'Дансаар');
                              }
                            }
                          }}
                          style={{
                            flex: 1,
                            padding: '4px 2px',
                            fontSize: '10px',
                            borderRadius: '6px',
                            border: isActive ? '1px solid #10b981' : '1px solid var(--line)',
                            background: isActive ? '#ecfdf5' : 'var(--paper)',
                            color: isActive ? '#065f46' : 'var(--text-main)',
                            fontWeight: isActive ? 700 : 500,
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Төлбөрийн визуал прогресс бар & 2 Картын задаргаа */}
                  {(() => {
                    const p1 = Math.min(100, Math.max(0, Number(formValues.payment_percent_1 ?? 50)));
                    const p2 = Math.max(0, 100 - p1);
                    const advanceAmt = Math.round((prices.finalPrice * p1) / 100);
                    const remainingAmt = Math.max(0, prices.finalPrice - advanceAmt);

                    return (
                      <div>
                        <div style={{
                          display: 'flex',
                          height: '8px',
                          borderRadius: '999px',
                          overflow: 'hidden',
                          background: '#e2e8f0',
                          marginBottom: '10px'
                        }}>
                          <div style={{
                            width: `${p1}%`,
                            background: '#10b981',
                            transition: 'width 0.25s ease'
                          }} title={`Урьдчилгаа: ${p1}% (${advanceAmt.toLocaleString()} ₮)`} />
                          <div style={{
                            width: `${p2}%`,
                            background: p2 > 0 ? '#f59e0b' : '#10b981',
                            transition: 'width 0.25s ease'
                          }} title={`Үлдэгдэл: ${p2}% (${remainingAmt.toLocaleString()} ₮)`} />
                        </div>

                        {/* 2 Картын харьцуулалт: Урьдчилгаа ба Үлдэгдэл (Босоо дээр доор) */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                          {/* 1. Урьдчилгаа картын блок */}
                          <div style={{
                            background: '#f0fdf4',
                            border: '1px solid #bbf7d0',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px'
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#166534' }}>
                                  🟢 1. Урьдчилгаа
                                </span>
                                <span style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  color: '#15803d',
                                  background: '#dcfce7',
                                  border: '1px solid #86efac',
                                  padding: '1px 6px',
                                  borderRadius: '999px'
                                }}>
                                  {p1}%
                                </span>
                              </div>
                              <div style={{
                                fontFamily: "'IBM Plex Mono', monospace",
                                fontSize: '13px',
                                fontWeight: 800,
                                color: '#15803d'
                              }}>
                                {advanceAmt.toLocaleString()} ₮
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              <select
                                {...register("payment_method_1")}
                                value={formValues.payment_method_1 || 'Дансаар'}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setValue("payment_method_1", val);
                                  if (val === 'Бартер') {
                                    setValue('order_type', 'BARTER');
                                    setValue('payment_percent_1', 100);
                                    setValue('payment_percent_2', 0);
                                  } else if (val === 'Хандив') {
                                    setValue('order_type', 'DONATION');
                                    setValue('payment_percent_1', 100);
                                    setValue('payment_percent_2', 0);
                                  } else if (formValues.order_type === 'BARTER' || formValues.order_type === 'DONATION') {
                                    setValue('order_type', 'STANDARD');
                                  }
                                }}
                                style={{ flex: 1, padding: '5px 8px', fontSize: '11.5px', borderRadius: '5px', border: '1px solid #86efac', background: '#fff', color: '#1e293b', fontWeight: 500 }}
                              >
                                <option value="Дансаар">Дансаар</option>
                                <option value="Бэлэн">Бэлэн</option>
                                <option value="QPay">QPay</option>
                                <option value="Картаар">Картаар</option>
                                <option value="Гэрээгээр">Гэрээгээр</option>
                                <option value="Бартер">Бартер</option>
                                <option value="Хандив">Хандив</option>
                              </select>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '2px', background: '#fff', border: '1px solid #86efac', borderRadius: '5px', padding: '1px 6px' }}>
                                <input
                                  type="number"
                                  step="any"
                                  value={formValues.payment_percent_1 ?? 50}
                                  onChange={(e) => {
                                    const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                                    setValue('payment_percent_1', val);
                                    setValue('payment_percent_2', 100 - val);
                                  }}
                                  style={{ width: '38px', padding: '4px 0', fontSize: '11.5px', textAlign: 'center', border: 'none', background: 'transparent', fontWeight: 700, color: '#166534', outline: 'none' }}
                                  title="Урьдчилгаа хувь (%)"
                                />
                                <span style={{ fontSize: '11px', color: '#166534', fontWeight: 600 }}>%</span>
                              </div>
                            </div>
                          </div>

                          {/* 2. Үлдэгдэл картын блок */}
                          <div style={{
                            background: p2 > 0 ? '#fffbeb' : '#f8fafc',
                            border: p2 > 0 ? '1px solid #fde68a' : '1px solid #e2e8f0',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px'
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '11.5px', fontWeight: 700, color: p2 > 0 ? '#92400e' : '#475569' }}>
                                  {p2 > 0 ? '🟠 2. Үлдэгдэл' : '✓ Бүрэн төлөлт'}
                                </span>
                                <span style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  color: p2 > 0 ? '#b45309' : '#475569',
                                  background: p2 > 0 ? '#fef3c7' : '#e2e8f0',
                                  border: p2 > 0 ? '1px solid #fcd34d' : '1px solid #cbd5e1',
                                  padding: '1px 6px',
                                  borderRadius: '999px'
                                }}>
                                  {p2}%
                                </span>
                              </div>
                              <div style={{
                                fontFamily: "'IBM Plex Mono', monospace",
                                fontSize: '13px',
                                fontWeight: 800,
                                color: p2 > 0 ? '#b45309' : '#475569'
                              }}>
                                {remainingAmt.toLocaleString()} ₮
                              </div>
                            </div>

                            {p2 > 0 ? (
                              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                <select
                                  {...register("payment_method_2")}
                                  style={{ flex: 1, padding: '5px 8px', fontSize: '11.5px', borderRadius: '5px', border: '1px solid #fcd34d', background: '#fff', color: '#1e293b', fontWeight: 500 }}
                                >
                                  <option value="Бэлэн болоход">Бэлэн болоход</option>
                                  <option value="Хүлээлгэн өгөхөд">Хүлээлгэн өгөхөд</option>
                                  <option value="Гэрээгээр 14 хоног">Гэрээгээр 14 хоног</option>
                                  <option value="Гэрээгээр 30 хоног">Гэрээгээр 30 хоног</option>
                                  <option value="Дансаар">Дансаар</option>
                                  <option value="Бэлэн">Бэлэн</option>
                                  <option value="Бартер">Бартер</option>
                                  <option value="Хандив">Хандив</option>
                                </select>
                                <div style={{
                                  fontSize: '11px',
                                  color: '#92400e',
                                  fontWeight: 600,
                                  padding: '3px 8px',
                                  background: '#fef3c7',
                                  borderRadius: '5px',
                                  whiteSpace: 'nowrap'
                                }}>
                                  Үлдэгдэл {p2}%
                                </div>
                              </div>
                            ) : (
                              <div style={{ fontSize: '11px', color: '#64748b', fontStyle: 'italic', padding: '2px 0' }}>
                                ✓ Урьдчилгаагаар 100% бүрэн төлөгдсөн тул үлдэгдэл төлбөр байхгүй.
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="erp-field" style={{ marginBottom: '10px' }}>
                    <label>Санхүүгийн тайлбар, тэмдэглэл</label>
                    <textarea {...register("finance_notes")} style={{ minHeight: '44px' }}></textarea>
                  </div>



                  {/* Захиалгын хураангуй (Хураангуйлсан/Маш жижиг) */}
                  <div style={{ marginTop: '12px', fontSize: '11.5px', background: 'var(--paper)', border: '1px solid var(--line)', borderRadius: '9px', padding: '10px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--muted-2)', textTransform: 'uppercase', marginBottom: '8px' }}>Задаргаа</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--muted)' }}>Захиалгын тоо:</span>
                      <span style={{ fontWeight: 600 }}>{Number(formValues.total_qty || 0).toLocaleString()} ш</span>
                    </div>
                    {formValues.design_cost ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                        <span style={{ color: 'var(--muted)' }}>Эх бэлтгэл:</span>
                        <span style={{ fontWeight: 600 }}>{Math.round(formValues.design_cost).toLocaleString()} ₮</span>
                      </div>
                    ) : null}
                  </div>

                </div>

                <div className="summary-actions">
                  {!isEdit ? (
                    <>
                      {isQuoteMode ? (
                        <button type="button" onClick={(e) => { e.preventDefault(); setSubmitType('Үнийн санал'); handleSubmit(onSubmit)(); }} className="erp-btn erp-btn-ghost erp-btn-block" disabled={isSubmitting}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></svg> {isSubmitting && submitType === 'Үнийн санал' ? '⏳ Уншиж байна...' : isSuccess && submitType === 'Үнийн санал' ? '✅ Амжилттай' : 'Үнийн санал хадгалах (Draft)'}
                        </button>
                      ) : (
                        <button type="button" onClick={(e) => { e.preventDefault(); setSubmitType('Шинэ захиалга'); handleSubmit(onSubmit)(); }} className="erp-btn erp-btn-primary erp-btn-block" disabled={isSubmitting}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg> {isSubmitting && submitType === 'Шинэ захиалга' ? '⏳ Уншиж байна...' : isSuccess && submitType === 'Шинэ захиалга' ? '✅ Амжилттай' : 'Захиалга үүсгэх'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button type="submit" className="erp-btn erp-btn-primary erp-btn-block" disabled={isSubmitting}>
                        {isSubmitting ? '⏳ Уншиж байна...' : isSuccess ? '✅ Амжилттай' : (isQuoteMode ? '💾 Үнийн санал шинэчлэх' : '💾 Захиалга шинэчлэх')}
                      </button>

                      {isQuoteMode && (
                        <button type="submit" onClick={() => setSubmitType('Шинэ захиалга')} className="erp-btn erp-btn-ghost erp-btn-block" style={{ color: '#10b981', borderColor: '#10b981', marginTop: '10px' }}>
                          📦 Захиалга болгож батлах
                        </button>
                      )}

                      {!isQuoteMode && orderId && initialData?.current_status === 'Бэлэн болсон' && (
                        <button type="button" onClick={async () => {
                          if (!confirm("Энэ захиалгыг хэрэглэгчид хүлээлгэн өгсөн гэж тэмдэглэх үү? (Дахин өөрчлөх боломжгүй)")) return;
                          try {
                            const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/orders/${orderId}/status`, {
                              method: 'PUT',
                              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                              body: JSON.stringify({ new_status: 'Хүлээлгэн өгсөн' })
                            });
                            if (res.ok) {
                              alert("Захиалгыг хүлээлгэн өгсөн төлөвт шилжүүллээ!");
                              window.location.href = '/sales/history';
                            } else {
                              const err = await res.json();
                              alert("Алдаа: " + err.error);
                            }
                          } catch (e) {
                            console.error(e);
                          }
                        }} className="erp-btn erp-btn-block" style={{ background: '#10b981', color: '#fff', marginTop: '10px', border: 'none' }}>
                          ✅ Хүлээлгэн өгөх
                        </button>
                      )}

                      {!isQuoteMode && orderId && (
                        <>
                          <button type="button" className="erp-btn erp-btn-ghost erp-btn-block" style={{ color: '#10b981', borderColor: '#10b981' }} onClick={async () => {
                            const name = window.prompt("Бэлэн загвар болгож хадгалах нэрээ оруулна уу (Жишээ: А5 24-нүүр Ширээний календар):");
                            if (!name) return;
                            try {
                              const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/templates/from-order/${orderId}`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                                body: JSON.stringify({ template_name: name })
                              });
                              if (res.ok) alert("Амжилттай хадгалагдлаа! Одоо шинэ захиалга үүсгэхдээ энэ загварыг шууд сонгох боломжтой.");
                              else alert("Алдаа гарлаа");
                            } catch (e) { console.error(e); }
                          }}>
                            💾 Загвар болгож хадгалах
                          </button>
                          <button type="button" className="erp-btn erp-btn-ghost erp-btn-block" style={{ color: 'var(--primary-color)', borderColor: 'var(--primary-color)' }} onClick={() => window.open(`/sales/orders/${orderId}/quote`, '_blank')}>
                            📄 Үнийн санал (PDF) хэвлэх
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {/* 📋 Үнийн санал хуулах (Copy Quote) */}
                  <button
                    type="button"
                    onClick={() => {
                      const pName = formValues.product_name || 'Бүтээгдэхүүн';
                      const pQty = Number(formValues.total_qty || 0).toLocaleString();
                      const pSize = formValues.size || '-';
                      const uPrice = prices.unitPrice.toLocaleString();
                      const tPrice = prices.finalPrice.toLocaleString();
                      const deadline = formValues.deadline || '-';
                      const text = `📌 ҮНИЙН САНАЛ:\n• Бүтээгдэхүүн: ${pName}\n• Хэмжээ: ${pSize}\n• Тоо ширхэг: ${pQty} ш\n• Нэгжийн үнэ: ${uPrice} ₮\n• Нийт дүн: ${tPrice} ₮\n• Хугацаа: ${deadline}`;
                      navigator.clipboard.writeText(text);
                      alert("Үнийн саналын хураангуй текстийг амжилттай хууллаа!");
                    }}
                    className="erp-btn erp-btn-ghost erp-btn-block"
                    style={{ marginTop: '10px', fontSize: '12px', borderColor: '#cbd5e1', color: '#334155' }}
                  >
                    📋 Үнийн санал хуулах
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>

        {/* Нэмэлт ажиллагаа сонгох Modal */}
        {showOperationsModal && (
          <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '0.75rem' }}>
            <div style={{ background: '#fff', borderRadius: '10px', width: '100%', maxWidth: '560px', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', overflow: 'hidden' }}>

              {/* Modal Header */}
              <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1rem' }}>⚙️</span>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>Нэмэлт ажиллагаа / заавар</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOperationsModal(false)}
                  style={{ background: 'transparent', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b', lineHeight: 1, padding: '2px 6px', borderRadius: '4px' }}
                  title="Хаах"
                >
                  &times;
                </button>
              </div>

              {/* Filter & Search Bar */}
              <div style={{ padding: '0.65rem 1rem', borderBottom: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <span style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', fontSize: '0.75rem', color: '#94a3b8' }}>🔍</span>
                    <input
                      type="text"
                      value={opModalSearch}
                      onChange={e => setOpModalSearch(e.target.value)}
                      placeholder="Ажиллагааны нэрээр хайх..."
                      style={{
                        width: '100%',
                        padding: '5px 24px 5px 28px',
                        fontSize: '0.8rem',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        outline: 'none'
                      }}
                    />
                    {opModalSearch && (
                      <button
                        type="button"
                        onClick={() => setOpModalSearch('')}
                        style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', fontSize: '0.9rem', lineHeight: 1 }}
                      >
                        &times;
                      </button>
                    )}
                  </div>

                  <select
                    value={opModalStage}
                    onChange={e => setOpModalStage(e.target.value)}
                    style={{ padding: '5px 8px', fontSize: '0.78rem', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', maxWidth: '140px' }}
                  >
                    <option value="All">Бүх дамжлага</option>
                    {PRODUCTION_STAGES.map(s => (
                      <option key={s.id} value={s.id}>{s.icon} {s.label}</option>
                    ))}
                  </select>
                </div>

                {/* Segmented Mini Tabs */}
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setOpModalTab('ALL')}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '4px',
                      fontSize: '0.74rem',
                      fontWeight: opModalTab === 'ALL' ? 700 : 500,
                      background: opModalTab === 'ALL' ? '#0f172a' : '#f1f5f9',
                      color: opModalTab === 'ALL' ? '#fff' : '#475569',
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    Бүгд ({masterPrices.filter(op => op.category === 'Ажиллагаа').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpModalTab('BILLABLE')}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '4px',
                      fontSize: '0.74rem',
                      fontWeight: opModalTab === 'BILLABLE' ? 700 : 500,
                      background: opModalTab === 'BILLABLE' ? '#16a34a' : '#f0fdf4',
                      color: opModalTab === 'BILLABLE' ? '#fff' : '#166534',
                      border: '1px solid ' + (opModalTab === 'BILLABLE' ? 'transparent' : '#bbf7d0'),
                      cursor: 'pointer'
                    }}
                  >
                    💵 Үнэ бодох ({masterPrices.filter(op => op.category === 'Ажиллагаа' && op.is_pricing !== false).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpModalTab('NON_BILLABLE')}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '4px',
                      fontSize: '0.74rem',
                      fontWeight: opModalTab === 'NON_BILLABLE' ? 700 : 500,
                      background: opModalTab === 'NON_BILLABLE' ? '#0284c7' : '#f0f9ff',
                      color: opModalTab === 'NON_BILLABLE' ? '#fff' : '#0369a1',
                      border: '1px solid ' + (opModalTab === 'NON_BILLABLE' ? 'transparent' : '#bae6fd'),
                      cursor: 'pointer'
                    }}
                  >
                    ⚙️ Заавар 0₮ ({masterPrices.filter(op => op.category === 'Ажиллагаа' && op.is_pricing === false).length})
                  </button>
                </div>
              </div>

              {/* Modal Body: Compact Items List */}
              <div style={{ padding: '0.75rem 1rem', overflowY: 'auto', flex: 1 }}>
                {(() => {
                  const search = opModalSearch.toLowerCase().trim();
                  const ops = masterPrices.filter((op: any) => {
                    if (op.category !== 'Ажиллагаа') return false;
                    if (opModalTab === 'BILLABLE' && op.is_pricing === false) return false;
                    if (opModalTab === 'NON_BILLABLE' && op.is_pricing !== false) return false;
                    if (opModalStage !== 'All' && (op.production_stage || 'POST_PRESS') !== opModalStage) return false;
                    if (search && !op.item_name.toLowerCase().includes(search)) return false;
                    return true;
                  });

                  if (ops.length === 0) {
                    return (
                      <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                        Тохирох ажиллагаа олдсонгүй.
                      </div>
                    );
                  }

                  const groups: { baseName: string, options: any[], isGroup: boolean }[] = [];
                  ops.forEach((op: any) => {
                    const match = op.item_name.match(/^(.*)\s*\((.*)\)$/);
                    if (match) {
                      const baseName = match[1].trim();
                      const variantName = match[2].trim();
                      let group = groups.find(g => g.baseName === baseName);
                      if (!group) {
                        group = { baseName, isGroup: true, options: [] };
                        groups.push(group);
                      }
                      group.options.push({ ...op, variantName });
                    } else {
                      groups.push({ baseName: op.item_name, isGroup: false, options: [{ ...op, variantName: op.item_name }] });
                    }
                  });

                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '6px' }}>
                      {groups.map(group => {
                        const activeOpInGroup = group.options.find(o => opFields.some((f: any) => f.operation_name === o.item_name));
                        const isAdded = !!activeOpInGroup;
                        const repOp = group.options[0];
                        const isPricing = repOp.is_pricing !== false;
                        const stageObj = PRODUCTION_STAGES.find(s => s.id === (repOp.production_stage || 'POST_PRESS'));

                        return (
                          <div key={group.baseName} style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                            padding: '5px 8px',
                            background: isAdded ? '#f0fdf4' : '#ffffff',
                            border: isAdded ? '1px solid #86efac' : '1px solid #e2e8f0',
                            borderRadius: '5px',
                            transition: 'all 0.1s ease',
                            boxShadow: isAdded ? '0 1px 2px rgba(22, 163, 74, 0.08)' : 'none'
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: isAdded ? 600 : 500, color: isAdded ? '#166534' : '#1e293b', flex: 1, minWidth: 0, overflow: 'hidden' }}>
                                <input
                                  type="checkbox"
                                  checked={isAdded}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      addQuickOp(group.options[0]);
                                    } else {
                                      const idx = opFields.findIndex((f: any) => group.options.some(o => o.item_name === f.operation_name));
                                      if (idx !== -1) removeOp(idx);
                                    }
                                  }}
                                  style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#16a34a', flexShrink: 0 }}
                                />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={group.baseName}>
                                  {group.baseName}
                                </span>
                              </label>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                                <span title={stageObj?.label} style={{ fontSize: '0.72rem' }}>
                                  {stageObj?.icon || '⚙️'}
                                </span>
                                <span style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  color: isPricing ? '#16a34a' : '#0284c7',
                                  background: isPricing ? '#f0fdf4' : '#f0f9ff',
                                  padding: '1px 4px',
                                  borderRadius: '3px',
                                  border: '1px solid ' + (isPricing ? '#dcfce7' : '#e0f2fe')
                                }}>
                                  {isPricing ? `${repOp.unit_cost?.toLocaleString()}₮` : '0₮'}
                                </span>
                              </div>
                            </div>

                            {isAdded && group.isGroup && (
                              <div style={{ marginTop: '2px', paddingLeft: '21px' }}>
                                <select
                                  value={activeOpInGroup?.item_name || ''}
                                  onChange={(e) => {
                                    const newOpName = e.target.value;
                                    const newOp = group.options.find(o => o.item_name === newOpName);
                                    if (newOp) {
                                      const idx = opFields.findIndex((f: any) => group.options.some(o => o.item_name === f.operation_name));
                                      if (idx !== -1) {
                                        const currentOp = formValues.operations?.[idx];
                                        updateOp(idx, {
                                          ...currentOp,
                                          operation_name: newOp.item_name,
                                          unit_cost: 0,
                                          qty: currentOp?.qty || 0,
                                          notes: currentOp?.notes || '',
                                          is_pricing: false,
                                          production_stage: newOp.production_stage || 'POST_PRESS'
                                        } as any);
                                      }
                                    }
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '2px 4px',
                                    fontSize: '0.74rem',
                                    borderRadius: '3px',
                                    border: '1px solid #86efac',
                                    background: '#fff',
                                    color: '#166534',
                                    outline: 'none',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {group.options.map(opt => (
                                    <option key={opt.id} value={opt.item_name}>{opt.variantName}</option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Modal Footer */}
              <div style={{ padding: '0.6rem 1rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Сонгогдсон: <strong style={{ color: '#0f172a' }}>{opFields.length}</strong> ажиллагаа
                </span>
                <button
                  type="button"
                  onClick={() => setShowOperationsModal(false)}
                  className="btn btn-primary"
                  style={{ padding: '0.35rem 1.25rem', fontSize: '0.82rem', fontWeight: 600, borderRadius: '5px' }}
                >
                  Болсон
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
