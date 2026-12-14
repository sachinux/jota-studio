// Image blend panel (browser only): shows the uploaded SOURCE image as a picture and blends it with the artwork.
// There is no second upload and no separate placement: the picture is the Source image, placed by Source placement.
// Built from the same descriptors and field helper as every other panel, so every slider has an editable number.

import { h, makeField, group } from './fields.js';
import { icon } from '../ui/icons.js';
import { IMAGE_LAYER_PARAMS, IMAGE_LAYER_DEFAULTS } from '../renderer/image-layer.js';
import { effectiveKind } from './source-panel.js';

export const IMAGE_SECTION_TITLES = ['Image blend'];

export function imageLayerSections({ doc, set, store, track, isOpen, lib, ui }) {
  const d0 = doc();
  const asset = effectiveKind(d0, ui) === 'image' ? d0.source.assets.image : null;
  if (!asset || lib.isMissing(asset.id) || lib.isLoading(asset.id)) return [];

  const field = (d) => track(makeField(d, {
    get: () => doc().imageLayer[d.key],
    // choosing a blend mode is a request to see it, so it also shows the image
    commit: (v, o) => set((s) => ({ ...s, imageLayer: { ...s.imageLayer, [d.key]: v, ...(d.key === 'mode' && v !== 'normal' ? { visible: true } : {}) } }), o),
    end: () => store.endGesture(),
    reset: () => set((s) => ({ ...s, imageLayer: { ...s.imageLayer, [d.key]: IMAGE_LAYER_DEFAULTS[d.key] } })),
  }));

  const warn = h('div', { class: 'inline-alert', 'data-kind': 'warning' }, icon('triangle-alert', { size: 16 }),
    'Figma may not keep the blend mode when this SVG is imported. The mode is saved in the file for reconstruction.');
  track({ root: warn, sync() { const l = doc().imageLayer; warn.hidden = !(l.visible && l.mode !== 'normal'); } });
  const reset = h('button', {
    type: 'button', class: 'btn', onclick: () => set((s) => ({ ...s, imageLayer: { ...IMAGE_LAYER_DEFAULTS } })),
  }, icon('rotate-ccw', { size: 16 }), 'Reset blend settings');

  return [group('Image blend', isOpen('Image blend', true), ...IMAGE_LAYER_PARAMS.map(field), warn, reset)];
}
