/**
 * S4WN v2 — Crisp inline SVG icons for all 20 ResourceType goods + Settler icon.
 * Zero external network fetches; renders identically across all browsers and OSes.
 */

import { ResourceType } from '../economy/types';

interface ResourceIconProps {
  resource: ResourceType;
  size?: number;
  title?: string;
}

export function ResourceIcon({ resource, size = 15, title }: ResourceIconProps) {
  return (
    <svg
      class="res-icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {renderResourceGlyph(resource)}
    </svg>
  );
}

export function SettlerIcon({ size = 15, title }: { size?: number; title?: string }) {
  return (
    <svg
      class="res-icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {/* Head */}
      <circle cx="8" cy="4.5" r="2.6" fill="#f3cfa0" stroke="#7c4f24" stroke-width="0.9" />
      {/* Medieval tunic / shoulders */}
      <path
        d="M3.2 14 C3.4 10.2 5.3 8.4 8 8.4 C10.7 8.4 12.6 10.2 12.8 14 Z"
        fill="#4ea86a"
        stroke="#225434"
        stroke-width="0.9"
      />
      {/* Belt */}
      <rect x="4.5" y="11.2" width="7" height="1.2" rx="0.5" fill="#d4af37" />
    </svg>
  );
}

function renderResourceGlyph(resource: ResourceType) {
  switch (resource) {
    case ResourceType.Wood:
      return (
        <>
          <rect x="1.5" y="5.2" width="11.5" height="5.6" rx="2.2" fill="#8b5a2b" stroke="#4e3015" stroke-width="1" />
          <ellipse cx="12.5" cy="8" rx="1.8" ry="2.6" fill="#d7a86e" stroke="#4e3015" stroke-width="0.9" />
          <circle cx="12.5" cy="8" r="0.8" fill="#8b5a2b" />
          <path d="M3.5 7.2 H9.5 M4.5 9 H8.5" stroke="#5c3918" stroke-width="0.8" stroke-linecap="round" />
        </>
      );
    case ResourceType.Planks:
      return (
        <>
          <rect x="1.5" y="3" width="13" height="3.2" rx="0.7" fill="#deb887" stroke="#7b5226" stroke-width="0.9" />
          <rect x="1.5" y="6.6" width="13" height="3.2" rx="0.7" fill="#cfa068" stroke="#7b5226" stroke-width="0.9" />
          <rect x="1.5" y="10.2" width="13" height="3.2" rx="0.7" fill="#e5c494" stroke="#7b5226" stroke-width="0.9" />
        </>
      );
    case ResourceType.Stone:
      return (
        <>
          <polygon points="2.5,12 1.8,7.2 5.4,3.5 11.2,4.2 14.2,8.4 12.2,12.5" fill="#9ea6ad" stroke="#4d555c" stroke-width="1" />
          <polygon points="5.4,3.5 11.2,4.2 9.4,7.8 4.2,7.2" fill="#c7ced4" />
          <polygon points="9.4,7.8 14.2,8.4 12.2,12.5 7.8,12.2" fill="#778087" />
        </>
      );
    case ResourceType.Coal:
      return (
        <>
          <polygon points="3,12.2 2,7.5 5.8,3.6 11.4,4.2 14,8.6 11.8,12.8" fill="#2f343a" stroke="#14171a" stroke-width="1" />
          <polygon points="5.8,3.6 10.2,4.8 8.4,7.4 4.4,6.8" fill="#525a64" />
          <circle cx="9.6" cy="9.2" r="0.8" fill="#7a8490" />
        </>
      );
    case ResourceType.IronOre:
      return (
        <>
          <polygon points="2.4,12.2 2,7.4 5.5,3.5 11.4,4 14,8.5 12,12.5" fill="#7c7570" stroke="#3f3a37" stroke-width="1" />
          <polygon points="5.5,5.5 7.8,4.8 8.4,7.2 5.8,7.8" fill="#c4784d" />
          <polygon points="9.2,8.2 11.8,7.6 11.2,10.5 8.8,10.2" fill="#b86b42" />
          <circle cx="5.2" cy="10" r="1.1" fill="#d18b62" />
        </>
      );
    case ResourceType.IronIngots:
      return (
        <>
          <polygon points="2,11.8 4.2,6.4 11.8,6.4 14,11.8" fill="#a8b4c0" stroke="#48535e" stroke-width="1" />
          <polygon points="4.2,6.4 5.6,4.2 10.4,4.2 11.8,6.4" fill="#d8e2ec" stroke="#48535e" stroke-width="0.9" />
          <line x1="4.8" y1="9.2" x2="11.2" y2="9.2" stroke="#dce5ee" stroke-width="0.9" />
        </>
      );
    case ResourceType.Gold:
      return (
        <>
          <polygon points="1.8,12 4,6.4 12,6.4 14.2,12" fill="#e6b422" stroke="#7c5a08" stroke-width="1" />
          <polygon points="4,6.4 5.5,4 10.5,4 12,6.4" fill="#ffe57f" stroke="#7c5a08" stroke-width="0.9" />
          <path d="M5.5 8.6 L7 10.6 M9.5 8.2 L10.8 10.2" stroke="#fff6c2" stroke-width="1" stroke-linecap="round" />
        </>
      );
    case ResourceType.Sulfur:
      return (
        <>
          <polygon points="3.5,12.8 5,5.2 8.2,2.4 11.5,5.5 12.8,12.5" fill="#e8d838" stroke="#7c6e0a" stroke-width="1" />
          <polygon points="8.2,2.4 11.5,5.5 8.6,8.2 6.4,5.6" fill="#fff58a" />
        </>
      );
    case ResourceType.Grain:
      return (
        <>
          <path d="M8 14 V3" stroke="#b68a24" stroke-width="1.2" stroke-linecap="round" />
          <ellipse cx="6.2" cy="5.2" rx="1.4" ry="2.2" transform="rotate(-25 6.2 5.2)" fill="#f0c850" stroke="#8a6214" stroke-width="0.7" />
          <ellipse cx="9.8" cy="5.8" rx="1.4" ry="2.2" transform="rotate(25 9.8 5.8)" fill="#f0c850" stroke="#8a6214" stroke-width="0.7" />
          <ellipse cx="6.2" cy="8.8" rx="1.4" ry="2.2" transform="rotate(-25 6.2 8.8)" fill="#e3b63a" stroke="#8a6214" stroke-width="0.7" />
          <ellipse cx="9.8" cy="9.4" rx="1.4" ry="2.2" transform="rotate(25 9.8 9.4)" fill="#e3b63a" stroke="#8a6214" stroke-width="0.7" />
        </>
      );
    case ResourceType.Flour:
      return (
        <>
          <path d="M4.5 6 C3.2 7.5 3.4 12.8 5.2 13.5 H10.8 C12.6 12.8 12.8 7.5 11.5 6 L10 4.5 H6 Z" fill="#efe9dc" stroke="#8c7d65" stroke-width="1" />
          <path d="M6 4.5 L5 2.6 H11 L10 4.5" fill="#dfd5c3" stroke="#8c7d65" stroke-width="0.9" />
          <line x1="5.5" y1="5.2" x2="10.5" y2="5.2" stroke="#a86a32" stroke-width="1.1" />
        </>
      );
    case ResourceType.Bread:
      return (
        <>
          <path d="M2 10.6 C2 6.2 4.6 4.4 8 4.4 C11.4 4.4 14 6.2 14 10.6 C14 12.2 12.8 12.6 11.2 12.6 H4.8 C3.2 12.6 2 12.2 2 10.6 Z" fill="#d99445" stroke="#754614" stroke-width="1" />
          <path d="M5.4 6.4 L6.4 8.6 M8 6.0 L8.8 8.4 M10.6 6.6 L11.2 8.6" stroke="#f7d399" stroke-width="1" stroke-linecap="round" />
        </>
      );
    case ResourceType.Fish:
      return (
        <>
          <path d="M5.4 5.5 L7.2 2.9 L9.8 5.2 Z" fill="#2b7fb8" stroke="#1d4b6b" stroke-width="0.8" stroke-linejoin="round" />
          <polygon points="11.2,8 14.8,4.8 13.5,8 14.8,11.2" fill="#2b7fb8" stroke="#1d4b6b" stroke-width="0.85" stroke-linejoin="round" />
          <path d="M1.5 8.1 C3.6 4.4 9 4.2 11.7 8 C9 11.8 3.6 11.6 1.5 8.1 Z" fill="#3898d4" stroke="#1d4b6b" stroke-width="0.95" />
          <path d="M2.6 8.6 C4.7 10.6 8.5 10.6 10.6 8.4 C8.2 9.4 4.8 9.4 2.6 8.6 Z" fill="#dff3ff" />
          <path d="M6.2 6.3 C6.9 7.3 6.9 8.7 6.2 9.7" stroke="#1d4b6b" stroke-width="0.75" stroke-linecap="round" />
          <circle cx="4.3" cy="7.3" r="0.95" fill="#102330" />
          <circle cx="4.05" cy="7.0" r="0.32" fill="#ffffff" />
        </>
      );
    case ResourceType.Livestock:
      return (
        <>
          {/* Wooden animal crate */}
          <rect x="2" y="6.8" width="12" height="7" rx="1" fill="#a8703b" stroke="#4e3015" stroke-width="0.9" />
          <line x1="2" y1="10.2" x2="14" y2="10.2" stroke="#5e3a18" stroke-width="0.9" />
          {/* Pink piglet peeking over the crate */}
          <ellipse cx="8" cy="6.2" rx="3.3" ry="2.7" fill="#f2b2b0" stroke="#7d3f3c" stroke-width="0.8" />
          <polygon points="5.2,4.4 6.2,2.6 7.4,4.2" fill="#f2b2b0" stroke="#7d3f3c" stroke-width="0.7" />
          <polygon points="10.8,4.4 9.8,2.6 8.6,4.2" fill="#f2b2b0" stroke="#7d3f3c" stroke-width="0.7" />
          <ellipse cx="8" cy="6.8" rx="1.4" ry="0.9" fill="#df8888" />
          <circle cx="6.7" cy="5.5" r="0.55" fill="#2d1d1c" />
          <circle cx="9.3" cy="5.5" r="0.55" fill="#2d1d1c" />
        </>
      );
    case ResourceType.Meat:
      return (
        <>
          <ellipse cx="7.4" cy="8.4" rx="4.6" ry="3.5" transform="rotate(-18 7.4 8.4)" fill="#c94b4b" stroke="#6b1d1d" stroke-width="1" />
          <ellipse cx="6.2" cy="8.2" rx="1.7" ry="1.3" fill="#f5d5c8" />
          <path d="M11.2 6.2 L14.2 4.5" stroke="#efe6d5" stroke-width="2" stroke-linecap="round" />
        </>
      );
    case ResourceType.Water:
      return (
        <>
          <path d="M8 2 C8 2 12.8 7.6 12.8 10.4 C12.8 12.9 10.7 14.4 8 14.4 C5.3 14.4 3.2 12.9 3.2 10.4 C3.2 7.6 8 2 8 2 Z" fill="#3ca5e8" stroke="#18527a" stroke-width="1" />
          <path d="M6.2 9.2 C5.8 10.4 6.2 11.6 7.2 12.2" stroke="#bce6ff" stroke-width="1.1" stroke-linecap="round" />
        </>
      );
    case ResourceType.Beer:
      return (
        <>
          <rect x="3.5" y="5" width="7.8" height="9" rx="1.3" fill="#d99428" stroke="#5e370a" stroke-width="1" />
          <path d="M11.3 6.8 H13 C13.7 6.8 14.1 7.4 14.1 8.2 V10.6 C14.1 11.4 13.7 12 13 12 H11.3" stroke="#5e370a" stroke-width="1.1" fill="none" />
          <path d="M3.2 5.2 C3 3.4 4.8 2.6 6.2 3.2 C7 2.2 8.8 2.2 9.6 3.2 C10.8 2.8 12 3.8 11.4 5.2 Z" fill="#fff7df" stroke="#b59457" stroke-width="0.7" />
          <line x1="5.6" y1="6.8" x2="5.6" y2="12.2" stroke="#f7cb6a" stroke-width="1" stroke-linecap="round" />
          <line x1="8.4" y1="7" x2="8.4" y2="12" stroke="#9e6212" stroke-width="0.8" stroke-linecap="round" />
        </>
      );
    case ResourceType.Honey:
      return (
        <>
          <rect x="4" y="5.4" width="8" height="8" rx="2.4" fill="#f2b224" stroke="#8a5608" stroke-width="1" />
          <rect x="5" y="3.2" width="6" height="2.2" rx="0.6" fill="#d97b1e" stroke="#753d08" stroke-width="0.9" />
          <path d="M5.6 8.2 H10.4" stroke="#ffe484" stroke-width="1.1" stroke-linecap="round" />
        </>
      );
    case ResourceType.Mead:
      return (
        <>
          <rect x="3.8" y="4.5" width="7.2" height="8.8" rx="1.2" fill="#d89b32" stroke="#6e450a" stroke-width="1" />
          <path d="M11 6.2 H12.8 C13.5 6.2 13.8 6.8 13.8 7.6 V9.8 C13.8 10.6 13.5 11.2 12.8 11.2 H11" stroke="#6e450a" stroke-width="1.1" fill="none" />
          <path d="M4.2 4.5 C4.6 3.2 6.2 3 7.4 3.4 C8.6 2.8 10.4 3.2 10.6 4.5 Z" fill="#fff4d6" />
        </>
      );
    case ResourceType.Wine:
      return (
        <>
          <rect x="6.6" y="2" width="2.8" height="3.2" rx="0.5" fill="#5e2138" stroke="#36101e" stroke-width="0.8" />
          <path d="M5 7 C5 5.8 6.6 5.2 6.6 5.2 H9.4 C9.4 5.2 11 5.8 11 7 V13.2 C11 13.8 10.5 14 9.8 14 H6.2 C5.5 14 5 13.8 5 13.2 Z" fill="#8f1d45" stroke="#3d0b1d" stroke-width="1" />
          <rect x="5.8" y="8.4" width="4.4" height="2.6" rx="0.4" fill="#f0d9a8" />
        </>
      );
    case ResourceType.Agave:
      return (
        <>
          <path d="M8 13 L3 7.5 L6.5 9.2 L5.2 3.8 L8 8 L10.8 3.8 L9.5 9.2 L13 7.5 Z" fill="#4f9e95" stroke="#1f4f49" stroke-width="0.9" stroke-linejoin="round" />
          <ellipse cx="8" cy="10.2" rx="2.7" ry="3.1" fill="#e6cf85" stroke="#7d6522" stroke-width="0.9" />
          <path d="M6.3 9.2 L9.7 11.4 M9.7 9.2 L6.3 11.4" stroke="#a68a3c" stroke-width="0.7" />
        </>
      );
    case ResourceType.Tequila:
      return (
        <>
          <rect x="6.4" y="2" width="3.2" height="2.6" rx="0.6" fill="#d4b079" stroke="#664b22" stroke-width="0.8" />
          <path d="M10.4 5.2 H12.2 C13.2 5.2 13.5 6.8 12.2 8.2 H10.8" stroke="#c79e5e" stroke-width="1.2" fill="none" />
          <path d="M5.6 5.8 C4.2 7.2 3.8 10.6 4.8 13 C5.2 13.8 6.4 14.1 8 14.1 C9.6 14.1 10.8 13.8 11.2 13 C12.2 10.6 11.8 7.2 10.4 5.8 Z" fill="#cf7f3d" stroke="#5e3210" stroke-width="0.9" />
          <path d="M4.5 9.6 L6.2 8.4 L8 9.8 L9.8 8.4 L11.5 9.6" stroke="#4eb5a8" stroke-width="1.1" fill="none" stroke-linejoin="round" />
          <circle cx="9.2" cy="11.6" r="0.9" fill="#ffd966" />
        </>
      );
    case ResourceType.Tools:
      return (
        <>
          <path d="M3.2 12.8 L9.6 6.4" stroke="#a66c36" stroke-width="2" stroke-linecap="round" />
          <path d="M7.5 3.6 L12.4 8.5 L10.6 10.2 L5.8 5.4 Z" fill="#9fb0bf" stroke="#3d4954" stroke-width="0.9" />
        </>
      );
    case ResourceType.Weapons:
      return (
        <>
          <path d="M3 13 L12.5 3.5" stroke="#d4e0eb" stroke-width="2" stroke-linecap="round" />
          <path d="M12.5 3.5 L13.5 2.5" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round" />
          <path d="M4.2 9.4 L6.8 12" stroke="#d4af37" stroke-width="1.6" stroke-linecap="round" />
          <path d="M2.6 13.4 L4.6 11.4" stroke="#7a4c22" stroke-width="1.8" stroke-linecap="round" />
        </>
      );
    default:
      return <circle cx="8" cy="8" r="5" fill="#b8b8b8" />;
  }
}
