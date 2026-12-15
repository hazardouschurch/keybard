import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode, useMemo } from "react";
import { ALTGR_LEGENDS_SETTING, DEFAULT_ALTGR_LEGENDS, DEFAULT_SHIFTED_LEGENDS, SHIFTED_LEGENDS_SETTING } from "@/lib/shiftedLegends";
import { altgrLegendsFromSearch, keyLegendsFromSearch } from "@/lib/deepLinks";
import { isKnownLayout, isOsLayoutId, layoutLabel, loadOsLayouts, osLayoutIdIgnoringCase, useOsLayoutsState } from "@/lib/osLayouts";
import { DEFAULT_KEY_LEGENDS, INTERNATIONAL_SETTING, resolveKeyLegendsLayout } from "@/lib/keyLegendsSetting";
import { AUTO_LAYOUT, detectBrowserLayout, resolveKeyLegends, useOverlayLayout, type BrowserLayout, type KeyLegendsStatus } from "@/lib/autoLegends";
import { MAX_FINGER_CLUSTER_SQUEEZE_U } from "@/constants/keyboard-visuals";
import { useOptionalSettings } from "@/contexts/SettingsContext";
import {
    DEFAULT_KEY_SIZE, DEFAULT_PANEL_POSITION, panelPositionFromSearch, isKeySizePreference, isPanelPositionPreference,
    KEY_SIZE_SETTING, PANEL_POSITION_SETTING,
} from "@/lib/appearance-settings";
import { autoKeySizeForWidth } from "@/lib/pickerShape";

export type KeyVariant = "default" | "medium" | "small";
export type LayoutMode = "sidebar" | "bottombar";

// Measured dimensions from EditorLayout
interface MeasuredDimensions {
    containerWidth: number;
    containerHeight: number;
    keyboardWidths: { default: number; medium: number; small: number };
    keyboardHeights: { default: number; medium: number; small: number };
    // Raw widths without squeeze reduction - used for squeeze calculation
    rawKeyboardWidths?: { default: number; medium: number; small: number };
    // Auto picks by width alone (the L picker: the layout keeps the height it needs).
    widthOnly?: boolean;
}

interface LayoutSettingsContextType {
    /** The layout the keys show: the chosen one, or for Automatic the one the computer is using (US when unknown). */
    internationalLayout: string;
    /** Settings > Key legends as chosen: "auto" (Automatic) or a layout id. */
    keyLegendsChoice: string;
    /** Where the shown layout came from, with a plain sentence for Settings. */
    keyLegendsStatus: KeyLegendsStatus;
    /** Digit and punctuation keys also show their shifted symbol (Settings > Appearance; on when absent). */
    showShiftedLegends?: boolean;
    /** Also show what AltGr types as a third legend (Settings > Appearance; off when absent). */
    showAltGrLegends?: boolean;
    /** Choose Key legends: "auto" or a layout id. */
    setInternationalLayout: (layout: string) => void;
    keyVariant: KeyVariant;
    setKeyVariant: (variant: KeyVariant) => void;
    layoutMode: LayoutMode;
    setLayoutMode: (mode: LayoutMode) => void;
    isAutoLayoutMode: boolean;
    setIsAutoLayoutMode: (auto: boolean) => void;
    isAutoKeySize: boolean;
    setIsAutoKeySize: (auto: boolean) => void;
    // Allow EditorLayout to provide actual measured dimensions for more accurate auto-sizing
    setMeasuredDimensions: (dimensions: MeasuredDimensions) => void;
    // Dynamic finger cluster squeeze: amount to shift each side toward center (in key units)
    fingerClusterSqueeze: number;
    // 3D isometric view mode
    is3DMode: boolean;
    setIs3DMode: (mode: boolean) => void;
    isThumb3DOffsetActive: boolean;
    setIsThumb3DOffsetActive: (active: boolean) => void;
    backdropOpacity: number;
    setBackdropOpacity: (opacity: number) => void;
}

const LayoutSettingsContext = createContext<LayoutSettingsContextType | undefined>(undefined);

export const LayoutSettingsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    // ?keyLegends=german opens with that Key legends layout (review links; not saved) until a layout is chosen.
    const layoutLink = useRef<string | null>((() => {
        const fromLink = typeof window === "undefined" ? null : keyLegendsFromSearch(window.location.search);
        // Ids are lower case except some generated ones (xkb-de-T3): those are matched whatever the case.
        const id = fromLink && (isKnownLayout(fromLink) ? fromLink : osLayoutIdIgnoringCase(fromLink));
        return id || null;
    })());
    const [keyLegendsChoice, setKeyLegendsChoice] = useState<string>(layoutLink.current ?? DEFAULT_KEY_LEGENDS);
    const [keyVariant, setKeyVariantState] = useState<KeyVariant>("default");
    const [layoutMode, setLayoutModeState] = useState<LayoutMode>("sidebar");
    const [isAutoLayoutMode, setIsAutoLayoutModeState] = useState<boolean>(true);
    const [manualLayoutMode, setManualLayoutMode] = useState<LayoutMode>("sidebar");
    const [isAutoKeySize, setIsAutoKeySizeState] = useState<boolean>(true);
    const [manualKeyVariant, setManualKeyVariant] = useState<KeyVariant>("default");
    const [measuredDimensions, setMeasuredDimensionsState] = useState<MeasuredDimensions | null>(null);
    const [is3DMode, setIs3DMode] = useState<boolean>(false);
    const [isThumb3DOffsetActive, setIsThumb3DOffsetActive] = useState<boolean>(false);
    const [backdropOpacity, setBackdropOpacity] = useState<number>(0.25);

    // Key size and panel position are stored preferences (Settings > Appearance).
    // Outside a SettingsProvider (isolated renders) they are kept in memory only.
    const settings = useOptionalSettings();
    const updateSetting = settings?.updateSetting;
    const storedKeySize = settings?.isLoaded ? settings.getSetting(KEY_SIZE_SETTING, DEFAULT_KEY_SIZE) : null;
    const storedPanelPosition = settings?.isLoaded ? settings.getSetting(PANEL_POSITION_SETTING, DEFAULT_PANEL_POSITION) : null;
    // Key legends (International keyboards) is stored: it is read once settings load, and the picker and
    // Settings write it back, so a German user stays German after a reload.
    const storedLayout = settings?.isLoaded ? resolveKeyLegendsLayout(settings.getSetting(INTERNATIONAL_SETTING, DEFAULT_KEY_LEGENDS)) : null;
    useEffect(() => {
        if (storedLayout && !layoutLink.current) setKeyLegendsChoice(storedLayout);
    }, [storedLayout]);
    const setInternationalLayout = useCallback((layout: string) => {
        layoutLink.current = null;
        setKeyLegendsChoice(layout);
        updateSetting?.(INTERNATIONAL_SETTING, layout);
    }, [updateSetting]);

    // Automatic: a connected Keybard Overlay says which layout the computer is using; without one, the
    // browser's keyboard map. That is read again only when it may have changed: the window comes back into
    // focus, or a modifier is released (Windows and most desktops switch layouts with modifier shortcuts).
    const overlayLayout = useOverlayLayout();
    const [browserLayout, setBrowserLayout] = useState<BrowserLayout | undefined>(undefined);
    const following = keyLegendsChoice === AUTO_LAYOUT && !overlayLayout?.available;
    useEffect(() => {
        if (!following || typeof window === "undefined") return;
        let alive = true, last = 0;
        // An unsure match is a new object each read: keep the old one while it says the same.
        const read = () => { void detectBrowserLayout().then((id) => { if (alive) setBrowserLayout((prev) => JSON.stringify(prev) === JSON.stringify(id) ? prev : id); }); };
        const onKeyUp = (e: KeyboardEvent) => {
            if (!["Shift", "Alt", "Control", "Meta", "OS"].includes(e.key)) return;
            const now = Date.now();
            if (now - last < 250) return;
            last = now; read();
        };
        const onVisible = () => { if (document.visibilityState === "visible") read(); };
        read();
        window.addEventListener("focus", read);
        window.addEventListener("keyup", onKeyUp, true);
        document.addEventListener("visibilitychange", onVisible);
        const keyboard = (navigator as Navigator & { keyboard?: EventTarget }).keyboard;
        keyboard?.addEventListener?.("layoutchange", read);
        return () => {
            alive = false;
            window.removeEventListener("focus", read);
            window.removeEventListener("keyup", onKeyUp, true);
            document.removeEventListener("visibilitychange", onVisible);
            keyboard?.removeEventListener?.("layoutchange", read);
        };
    }, [following]);
    // A generated layout's rows load on first use (osLayouts.ts); until they arrive the keys show US,
    // and if they can't load Settings says so instead of naming a layout the keys don't show.
    const osLayouts = useOsLayoutsState();
    const resolvedLegends = useMemo(() => resolveKeyLegends(keyLegendsChoice, overlayLayout, browserLayout), [keyLegendsChoice, overlayLayout, browserLayout]);
    const wantsOsLayout = isOsLayoutId(resolvedLegends.layoutId);
    useEffect(() => {
        if (wantsOsLayout && osLayouts === "idle") loadOsLayouts().catch(() => { /* osLayouts is "failed"; the status says so */ });
    }, [wantsOsLayout, osLayouts]);
    const keyLegendsStatus = useMemo<KeyLegendsStatus>(() => {
        if (!wantsOsLayout || osLayouts === "loaded") return resolvedLegends;
        const name = layoutLabel(resolvedLegends.layoutId);
        const text = osLayouts === "failed"
            ? `Keybard couldn't load the key legends for ${name}, so keys show English (US). Reload to try again.`
            : `Loading the key legends for ${name}.`;
        return { ...resolvedLegends, text };
    }, [resolvedLegends, wantsOsLayout, osLayouts]);
    const internationalLayout = wantsOsLayout && osLayouts !== "loaded" ? "us" : keyLegendsStatus.layoutId;
    const showShiftedLegends = settings ? settings.getSetting(SHIFTED_LEGENDS_SETTING, DEFAULT_SHIFTED_LEGENDS) === true : DEFAULT_SHIFTED_LEGENDS;

    // ?altgrLegends=on|off decides AltGr Symbols for this load only (review links; not saved).
    // The link holds only until the setting is changed in Settings, so the toggle works on a linked load.
    const storedAltGr = settings ? settings.getSetting(ALTGR_LEGENDS_SETTING, DEFAULT_ALTGR_LEGENDS) === true : DEFAULT_ALTGR_LEGENDS;
    // The snapshot of the stored value is taken only once settings have loaded, so loading is not mistaken for a change.
    const altgrLink = useRef<{ value: boolean | null; stored: boolean | null }>({ value: typeof window === "undefined" ? null : altgrLegendsFromSearch(window.location.search), stored: null });
    if (altgrLink.current.stored === null && (!settings || settings.isLoaded)) altgrLink.current.stored = storedAltGr;
    if (altgrLink.current.value !== null && altgrLink.current.stored !== null && altgrLink.current.stored !== storedAltGr) altgrLink.current.value = null;
    const showAltGrLegends = altgrLink.current.value ?? storedAltGr;

    useEffect(() => {
        if (!isKeySizePreference(storedKeySize)) return;
        if (storedKeySize === "auto") {
            setIsAutoKeySizeState(true);
        } else {
            setManualKeyVariant(storedKeySize);
            setIsAutoKeySizeState(false);
        }
    }, [storedKeySize]);

    // ?panelPosition=bottombar|sidebar puts the panel there for this load only (review links; not saved).
    // It holds until Panel position is changed in Settings.
    const positionLink = useRef<{ value: "sidebar" | "bottombar" | null; stored: unknown }>({ value: typeof window === "undefined" ? null : panelPositionFromSearch(window.location.search), stored: undefined });
    if (positionLink.current.stored === undefined && storedPanelPosition !== null) positionLink.current.stored = storedPanelPosition;
    if (positionLink.current.value && positionLink.current.stored !== undefined && positionLink.current.stored !== storedPanelPosition) positionLink.current.value = null;
    const linkedPosition = positionLink.current.value;
    const wantedPosition = linkedPosition ?? storedPanelPosition;

    useEffect(() => {
        if (!isPanelPositionPreference(wantedPosition)) return;
        if (wantedPosition === "auto") {
            setIsAutoLayoutModeState(true);
        } else {
            setManualLayoutMode(wantedPosition);
            setIsAutoLayoutModeState(false);
        }
    }, [wantedPosition]);

    // Use refs to track current values without triggering re-renders during calculation
    const measuredDimensionsRef = useRef<MeasuredDimensions | null>(null);

    const setMeasuredDimensions = useCallback((dimensions: MeasuredDimensions) => {
        measuredDimensionsRef.current = dimensions;
        setMeasuredDimensionsState(dimensions);
    }, []);

    // Calculate finger cluster squeeze: how much to shift each side toward center
    // This allows medium keys to fit in narrower containers by reducing the gap between halves
    const fingerClusterSqueeze = useMemo(() => {
        if (!measuredDimensions) return 0;

        const { containerWidth, keyboardWidths, rawKeyboardWidths } = measuredDimensions;

        // Use raw widths for overflow calculation (squeeze-aware widths are for auto-sizing)
        const widthsForCalculation = rawKeyboardWidths ?? keyboardWidths;

        // Get current keyboard width based on variant (using raw/uncompressed width)
        const currentWidth = keyVariant === 'small'
            ? widthsForCalculation.small
            : keyVariant === 'medium'
                ? widthsForCalculation.medium
                : widthsForCalculation.default;

        // Calculate overflow
        const overflow = currentWidth - containerWidth;
        if (overflow <= 0) return 0;

        // Convert overflow to key units and divide by 2 (squeeze both sides)
        const unitSize = keyVariant === 'small' ? 30 : keyVariant === 'medium' ? 45 : 60;
        const squeezePerSide = overflow / unitSize / 2;

        // Cap at max squeeze (50% of the ~2.3u gap between halves)
        return Math.min(squeezePerSide, MAX_FINGER_CLUSTER_SQUEEZE_U);
    }, [measuredDimensions, keyVariant]);

    // Handle auto-switching based on available space
    const updateAutoLayout = useCallback(() => {
        if (!isAutoLayoutMode && !isAutoKeySize) return;

        const measured = measuredDimensionsRef.current;

        // If we have measured dimensions, use the actual container dimensions directly
        if (measured && isAutoKeySize) {
            // Direct comparison: does the keyboard fit at each size (both width AND height)?
            const containerWidth = measured.containerWidth;
            const containerHeight = measured.containerHeight;
            const widths = measured.keyboardWidths;
            const heights = measured.keyboardHeights;

            // Check if size fits both width and height
            const fitsAt = (size: KeyVariant) =>
                containerWidth >= widths[size] && containerHeight >= heights[size];

            let bestSize: KeyVariant = "small";
            if (measured.widthOnly) {
                bestSize = autoKeySizeForWidth(containerWidth, widths);
            } else if (fitsAt("default")) {
                bestSize = "default";
            } else if (fitsAt("medium")) {
                bestSize = "medium";
            }
            setKeyVariantState(bestSize);
        }

        // Auto placement follows the viewport, not whether opening a panel makes
        // the board fit. A constrained board pans without moving the user's tools.
        if (isAutoLayoutMode) {
            setLayoutModeState(window.innerWidth >= 900 ? "sidebar" : "bottombar");
        }

    }, [isAutoLayoutMode, isAutoKeySize]);

    // Listen for window resize
    useEffect(() => {
        const handleResize = () => {
            updateAutoLayout();
        };

        // Set initial value
        updateAutoLayout();

        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, [updateAutoLayout]);

    // Recalculate readable key size when the canvas changes. Placement still
    // depends only on viewport width, so opening a panel cannot move the tools.
    useEffect(() => {
        updateAutoLayout();
    }, [measuredDimensions, updateAutoLayout]);

    // When auto mode is disabled, use the manual setting
    useEffect(() => {
        if (!isAutoLayoutMode) {
            setLayoutModeState(manualLayoutMode);
        }
    }, [isAutoLayoutMode, manualLayoutMode]);

    // When auto key size is disabled, use the manual setting
    useEffect(() => {
        if (!isAutoKeySize) {
            setKeyVariantState(manualKeyVariant);
        }
    }, [isAutoKeySize, manualKeyVariant]);

    // Wrapper to handle manual mode changes
    const setLayoutMode = useCallback((mode: LayoutMode) => {
        setManualLayoutMode(mode);
        setIsAutoLayoutModeState(false); // Disable auto when user manually selects
        setLayoutModeState(mode);
        updateSetting?.(PANEL_POSITION_SETTING, mode);
    }, [updateSetting]);

    const setIsAutoLayoutMode = useCallback((auto: boolean) => {
        setIsAutoLayoutModeState(auto);
        updateSetting?.(PANEL_POSITION_SETTING, auto ? "auto" : manualLayoutMode);
    }, [updateSetting, manualLayoutMode]);

    // Wrapper to handle manual key variant changes
    const setKeyVariant = useCallback((variant: KeyVariant) => {
        setManualKeyVariant(variant);
        setIsAutoKeySizeState(false); // Disable auto when user manually selects
        setKeyVariantState(variant);
        updateSetting?.(KEY_SIZE_SETTING, variant);
    }, [updateSetting]);

    const setIsAutoKeySize = useCallback((auto: boolean) => {
        setIsAutoKeySizeState(auto);
        updateSetting?.(KEY_SIZE_SETTING, auto ? "auto" : manualKeyVariant);
    }, [updateSetting, manualKeyVariant]);

    return (
        <LayoutSettingsContext.Provider value={{
            internationalLayout,
            keyLegendsChoice,
            keyLegendsStatus,
            showShiftedLegends,
            showAltGrLegends,
            setInternationalLayout,
            keyVariant,
            setKeyVariant,
            layoutMode,
            setLayoutMode,
            isAutoLayoutMode,
            setIsAutoLayoutMode,
            isAutoKeySize,
            setIsAutoKeySize,
            setMeasuredDimensions,
            fingerClusterSqueeze,
            is3DMode,
            setIs3DMode,
            isThumb3DOffsetActive,
            setIsThumb3DOffsetActive,
            backdropOpacity,
            setBackdropOpacity,
        }}>
            {children}
        </LayoutSettingsContext.Provider>
    );
};

/** For code that only has work to do when the settings exist (the Overlay sync), so it can sit outside a provider in tests. */
export const useOptionalLayoutSettings = () => useContext(LayoutSettingsContext);

export const useLayoutSettings = () => {
    const context = useContext(LayoutSettingsContext);
    if (!context) {
        throw new Error("useLayoutSettings must be used within a LayoutSettingsProvider");
    }
    return context;
};
