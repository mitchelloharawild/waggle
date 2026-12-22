/**
 * The place for a scanner when choosing a part (area D). Set it to a component
 * and it appears above every list of parts; it calls onAsset with the scanned part's id.
 */
import type { ComponentType } from "react";

export const PartScanner: ComponentType<{ onAsset: (assetId: string) => void }> | null = null as ComponentType<{ onAsset: (assetId: string) => void }> | null;
