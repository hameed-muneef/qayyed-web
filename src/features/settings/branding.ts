/**
 * Business branding for reports and statements: shop phone, address, and optional logo image.
 * Stored per active book under `qy.settings.branding`.
 */

import { defineStore } from '../../lib/storage';

export interface BusinessBranding {
  readonly phone: string;
  readonly address: string;
  readonly logoDataUrl: string | null;
  readonly ownerName?: string;
  readonly activity?: string;
  readonly stampDataUrl?: string | null;
  readonly signatureDataUrl?: string | null;
  readonly paymentDetails?: string;
  readonly defaultFooterNote?: string;
}

const DEFAULT_BRANDING: BusinessBranding = {
  phone: '',
  address: '',
  logoDataUrl: null,
  ownerName: '',
  activity: '',
  stampDataUrl: null,
  signatureDataUrl: null,
  paymentDetails: '',
  defaultFooterNote: '',
};

function isOptionalDataImage(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return typeof value === 'string' && value.startsWith('data:image/');
}

function isBranding(raw: unknown): raw is BusinessBranding {
  if (typeof raw !== 'object' || raw === null) return false;
  const b = raw as Record<string, unknown>;
  if (typeof b['phone'] !== 'string' || b['phone'].length > 32) return false;
  if (typeof b['address'] !== 'string' || b['address'].length > 140) return false;
  if (b['ownerName'] !== undefined && (typeof b['ownerName'] !== 'string' || b['ownerName'].length > 80)) {
    return false;
  }
  if (b['activity'] !== undefined && (typeof b['activity'] !== 'string' || b['activity'].length > 80)) {
    return false;
  }
  if (
    b['paymentDetails'] !== undefined &&
    (typeof b['paymentDetails'] !== 'string' || b['paymentDetails'].length > 180)
  ) {
    return false;
  }
  if (
    b['defaultFooterNote'] !== undefined &&
    (typeof b['defaultFooterNote'] !== 'string' || b['defaultFooterNote'].length > 200)
  ) {
    return false;
  }
  if (
    b['logoDataUrl'] !== null &&
    (typeof b['logoDataUrl'] !== 'string' || !b['logoDataUrl'].startsWith('data:image/'))
  ) {
    return false;
  }
  if (!isOptionalDataImage(b['stampDataUrl'])) return false;
  if (!isOptionalDataImage(b['signatureDataUrl'])) return false;
  return true;
}

export const brandingStore = defineStore<BusinessBranding>('qy.settings.branding', {
  version: 1,
  initial: () => DEFAULT_BRANDING,
  validate: isBranding,
});

/** Compress an uploaded shop logo into a compact square-ish PNG/JPEG data URL. */
export async function compressLogoFile(file: File, maxDim = 256): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read-failed'));
    reader.readAsDataURL(file);
  });

  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx === null) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('decode-failed'));
    img.src = dataUrl;
  });
}

/** Format shop contact details into a single Arabic line for report headers. */
export function brandingSubtitle(branding: BusinessBranding): string | null {
  const parts = [branding.phone.trim(), branding.address.trim()].filter((p) => p !== '');
  return parts.length === 0 ? null : parts.join(' · ');
}
