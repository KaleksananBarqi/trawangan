// Layanan Domain Drawing Templates Global per Tipe Alat Gambar (#246 & #240)
import type {
  DrawingTemplate,
  DrawingTemplateStyle,
  DrawingTemplateText,
} from '../types/market';
import { storage } from './persistence';
import type { IPersistenceService } from './persistence/types';
import { safeClone } from '../utils/safeClone';
import {
  mergeDrawingTextTemplateStyle,
  normalizeDrawingText,
  resolveDrawingStylePatchFromText,
} from './drawingTextHelper';

export type DrawingTemplatePersistencePort = Pick<
  IPersistenceService,
  'listDrawingTemplates' | 'upsertDrawingTemplate' | 'deleteDrawingTemplate' | 'setDefaultDrawingTemplate'
>;

export interface DrawingLike {
  id?: string;
  type?: string;
  style?: DrawingTemplateStyle | Record<string, unknown>;
  text?: DrawingTemplateText | Record<string, unknown> | null;
  props?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface DrawingTemplateSnapshot {
  templatesByTool: Record<string, DrawingTemplate[]>;
  activeTemplateByTool: Record<string, string | null>;
  hydrated: boolean;
}

type Subscriber = (snapshot: DrawingTemplateSnapshot) => void;

function generateTemplateId(toolType: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `dtpl_${toolType}_${random}`;
}

/**
 * Memeriksa apakah objek gambar memiliki teks label non-kosong.
 */
export function hasDrawingText(drawing: DrawingLike | null | undefined): boolean {
  if (!drawing?.text || typeof drawing.text !== 'object') return false;
  const val =
    typeof drawing.text.value === 'string'
      ? drawing.text.value
      : typeof drawing.text.content === 'string'
        ? drawing.text.content
        : '';
  return val.trim().length > 0;
}

/**
 * Mengekstrak payload `style`, `text` (jika disertakan), dan `props` dari objek gambar kanvas.
 */
function extractTemplatePayload(drawing: DrawingLike, includeText: boolean): {
  style: DrawingTemplateStyle;
  text: DrawingTemplateText | null;
  props: Record<string, unknown> | null;
} {
  const style: DrawingTemplateStyle =
    drawing.style && typeof drawing.style === 'object' ? safeClone(drawing.style) : {};
  const text: DrawingTemplateText | null =
    includeText && drawing.text && typeof drawing.text === 'object'
      ? (normalizeDrawingText(drawing.text) as unknown as DrawingTemplateText)
      : null;
  const props: Record<string, unknown> | null =
    drawing.props && typeof drawing.props === 'object' ? safeClone(drawing.props) : null;
  return { style, text, props };
}

/**
 * Membangun patch parsial untuk `chart.drawings.update(id, patch)` dari template.
 * - Jika `template.includeText === false`, properti `text` tidak disertakan agar teks manual tetap utuh.
 * - Jika `template.includeText === true`, gaya tipografi template diterapkan tanpa menimpa
 *   `text.value` eksisting yang non-kosong (`template.text.value` hanya dipakai saat drawing kosong).
 */
export function buildPatchFromTemplate(
  template: DrawingTemplate,
  existingDrawing?: DrawingLike | null
): Partial<DrawingLike> {
  const baseStyle =
    existingDrawing?.style && typeof existingDrawing.style === 'object'
      ? safeClone(existingDrawing.style)
      : {};
  let mergedStyle: DrawingTemplateStyle = {
    ...baseStyle,
    ...safeClone(template.style || {}),
  };

  const patch: Partial<DrawingLike> = {
    style: mergedStyle,
  };

  if (template.props && typeof template.props === 'object') {
    const baseProps =
      existingDrawing?.props && typeof existingDrawing.props === 'object'
        ? safeClone(existingDrawing.props)
        : {};
    patch.props = {
      ...baseProps,
      ...safeClone(template.props),
    };
  }

  if (template.includeText && template.text && typeof template.text === 'object') {
    const mergedText = mergeDrawingTextTemplateStyle(template.text, existingDrawing?.text);
    patch.text = mergedText as unknown as DrawingTemplateText;
    const styleFromText = resolveDrawingStylePatchFromText(
      template.toolType || existingDrawing?.type,
      mergedText,
      mergedStyle
    );
    if (styleFromText) {
      mergedStyle = styleFromText as DrawingTemplateStyle;
      patch.style = mergedStyle;
    }
  }

  return patch;
}

export class DrawingTemplateService {
  private readonly persistence: DrawingTemplatePersistencePort;
  private templates: DrawingTemplate[] = [];
  private activeTemplateByTool: Record<string, string | null> = {};
  private hydrated = false;
  private hydratePromise: Promise<DrawingTemplate[]> | null = null;
  private subscribers = new Set<Subscriber>();

  constructor(persistence: DrawingTemplatePersistencePort = storage) {
    this.persistence = persistence;
  }

  private sortTemplates(list: DrawingTemplate[]): DrawingTemplate[] {
    return [...list].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      if (b.updatedAt !== a.updatedAt) return (b.updatedAt || 0) - (a.updatedAt || 0);
      return a.name.localeCompare(b.name);
    });
  }

  private buildTemplatesByTool(): Record<string, DrawingTemplate[]> {
    const grouped: Record<string, DrawingTemplate[]> = {};
    for (const tpl of this.templates) {
      if (!grouped[tpl.toolType]) {
        grouped[tpl.toolType] = [];
      }
      grouped[tpl.toolType].push(safeClone(tpl));
    }
    for (const key of Object.keys(grouped)) {
      grouped[key] = this.sortTemplates(grouped[key]);
    }
    return grouped;
  }

  public getSnapshot(): DrawingTemplateSnapshot {
    return {
      templatesByTool: this.buildTemplatesByTool(),
      activeTemplateByTool: { ...this.activeTemplateByTool },
      hydrated: this.hydrated,
    };
  }

  public subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const fn of this.subscribers) {
      try {
        fn(snap);
      } catch (err) {
        console.warn('[DrawingTemplateService] Error pada subscriber:', err);
      }
    }
  }

  public async hydrate(force = false): Promise<DrawingTemplate[]> {
    if (this.hydrated && !force) {
      return this.templates.map((t) => safeClone(t));
    }
    if (this.hydratePromise && !force) {
      return this.hydratePromise;
    }

    const run = (async () => {
      const loaded = await this.persistence.listDrawingTemplates();
      this.templates = Array.isArray(loaded) ? loaded.map((t) => safeClone(t)) : [];
      this.hydrated = true;
      this.notify();
      return this.templates.map((t) => safeClone(t));
    })();

    this.hydratePromise = run;
    try {
      return await run;
    } finally {
      if (this.hydratePromise === run) {
        this.hydratePromise = null;
      }
    }
  }

  public getTemplatesForTool(toolType: string): DrawingTemplate[] {
    if (!toolType) return [];
    return this.sortTemplates(
      this.templates.filter((t) => t.toolType === toolType).map((t) => safeClone(t))
    );
  }

  public getTemplateById(id: string): DrawingTemplate | null {
    const found = this.templates.find((t) => t.id === id);
    return found ? safeClone(found) : null;
  }

  public getDefaultTemplateForTool(toolType: string): DrawingTemplate | null {
    if (!toolType) return null;
    const found = this.templates.find((t) => t.toolType === toolType && t.isDefault);
    return found ? safeClone(found) : null;
  }

  public getSelectedActiveTemplateId(toolType: string): string | null {
    return this.activeTemplateByTool[toolType] ?? null;
  }

  public setActiveTemplateForTool(toolType: string, templateId: string | null): void {
    if (!toolType) return;
    if (templateId === null) {
      this.activeTemplateByTool = {
        ...this.activeTemplateByTool,
        [toolType]: null,
      };
    } else {
      const exists = this.templates.some((t) => t.id === templateId && t.toolType === toolType);
      this.activeTemplateByTool = {
        ...this.activeTemplateByTool,
        [toolType]: exists ? templateId : null,
      };
    }
    this.notify();
  }

  /**
   * Mengembalikan template efektif untuk alat gambar tertentu:
   * - jika pengguna memilih template aktif eksplisit (termasuk `null` untuk mode polos), gunakan pilihan itu
   * - selain itu fallback ke template default (`isDefault === true`) milik tool tersebut.
   */
  public getActiveTemplateForTool(toolType: string): DrawingTemplate | null {
    if (!toolType) return null;
    const hasExplicitSelection = Object.prototype.hasOwnProperty.call(
      this.activeTemplateByTool,
      toolType
    );
    if (hasExplicitSelection) {
      const explicitId = this.activeTemplateByTool[toolType];
      if (!explicitId) return null;
      const matched = this.templates.find((t) => t.id === explicitId && t.toolType === toolType);
      if (matched) return safeClone(matched);
    }
    return this.getDefaultTemplateForTool(toolType);
  }

  public async saveTemplateFromDrawing(
    drawing: DrawingLike,
    name: string,
    includeText?: boolean,
    options?: { isDefault?: boolean }
  ): Promise<DrawingTemplate> {
    const toolType = typeof drawing?.type === 'string' ? drawing.type.trim() : '';
    const cleanName = name.trim();
    if (!toolType) {
      throw new Error('Tipe alat gambar (toolType) wajib tersedia untuk menyimpan template');
    }
    if (!cleanName) {
      throw new Error('Nama template gambar tidak boleh kosong');
    }

    const shouldIncludeText = includeText ?? hasDrawingText(drawing);
    const { style, text, props } = extractTemplatePayload(drawing, shouldIncludeText);
    const now = Date.now();
    const isDefault = Boolean(options?.isDefault);

    const record: DrawingTemplate = {
      id: generateTemplateId(toolType),
      toolType,
      name: cleanName,
      style,
      text,
      props,
      includeText: shouldIncludeText,
      isDefault,
      createdAt: now,
      updatedAt: now,
    };

    await this.persistence.upsertDrawingTemplate(record);

    if (isDefault) {
      this.templates = this.templates.map((t) =>
        t.toolType === toolType ? { ...t, isDefault: false } : t
      );
    }
    this.templates = [...this.templates, safeClone(record)];
    this.notify();
    return safeClone(record);
  }

  public async overwriteTemplateFromDrawing(
    templateId: string,
    drawing: DrawingLike,
    includeText?: boolean
  ): Promise<DrawingTemplate | null> {
    const existing = this.templates.find((t) => t.id === templateId);
    if (!existing) return null;

    const shouldIncludeText = includeText ?? existing.includeText;
    const { style, text, props } = extractTemplatePayload(drawing, shouldIncludeText);
    const updated: DrawingTemplate = {
      ...safeClone(existing),
      style,
      text,
      props,
      includeText: shouldIncludeText,
      updatedAt: Date.now(),
    };

    await this.persistence.upsertDrawingTemplate(updated);
    this.templates = this.templates.map((t) => (t.id === templateId ? safeClone(updated) : t));
    this.notify();
    return safeClone(updated);
  }

  public async renameTemplate(templateId: string, newName: string): Promise<DrawingTemplate | null> {
    const cleanName = newName.trim();
    if (!cleanName) {
      throw new Error('Nama template baru tidak boleh kosong');
    }
    const existing = this.templates.find((t) => t.id === templateId);
    if (!existing) return null;

    const updated: DrawingTemplate = {
      ...safeClone(existing),
      name: cleanName,
      updatedAt: Date.now(),
    };

    await this.persistence.upsertDrawingTemplate(updated);
    this.templates = this.templates.map((t) => (t.id === templateId ? safeClone(updated) : t));
    this.notify();
    return safeClone(updated);
  }

  public async deleteTemplate(templateId: string): Promise<void> {
    const existing = this.templates.find((t) => t.id === templateId);
    await this.persistence.deleteDrawingTemplate(templateId);
    this.templates = this.templates.filter((t) => t.id !== templateId);

    if (existing && this.activeTemplateByTool[existing.toolType] === templateId) {
      const nextActive = { ...this.activeTemplateByTool };
      delete nextActive[existing.toolType];
      this.activeTemplateByTool = nextActive;
    }
    this.notify();
  }

  public async setDefaultTemplate(toolType: string, templateId: string | null): Promise<void> {
    await this.persistence.setDefaultDrawingTemplate(toolType, templateId);
    const now = Date.now();
    this.templates = this.templates.map((t) => {
      if (t.toolType !== toolType) return t;
      if (templateId && t.id === templateId) {
        return { ...t, isDefault: true, updatedAt: now };
      }
      return { ...t, isDefault: false };
    });
    if (templateId !== null && Object.prototype.hasOwnProperty.call(this.activeTemplateByTool, toolType)) {
      const nextActive = { ...this.activeTemplateByTool };
      delete nextActive[toolType];
      this.activeTemplateByTool = nextActive;
    }
    this.notify();
  }
}

export const drawingTemplateService = new DrawingTemplateService();
