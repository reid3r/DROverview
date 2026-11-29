import brand from "virtual:brand";
import { useStore } from "../app/store";

/** Firm logo and name when private branding is installed; otherwise the neutral product mark. */
export function BrandMark({ size = 36, showName = true }: { size?: number; showName?: boolean }) {
  const firmName = useStore((s) => s.ws.firmName);
  if (brand) {
    return (
      <div className="brand">
        <img src={brand.logo} alt={brand.name} width={size} height={size} className="brand-logo" />
        {showName && <div className="brand-name">{brand.short}</div>}
      </div>
    );
  }
  return (
    <div className="brand">
      <div className="brand-mark" aria-hidden style={{ width: size * 0.8, height: size * 0.8 }}>DR</div>
      {showName && <div className="brand-name">{firmName}</div>}
    </div>
  );
}

export const hasBrand = !!brand;
export const brandName = brand?.name ?? null;
export const brandLogo = brand?.logo ?? "";
