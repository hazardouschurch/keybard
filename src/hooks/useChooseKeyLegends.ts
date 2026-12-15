import { useCallback } from "react";
import { useOptionalPanels } from "@/contexts/PanelsContext";
import { useLayoutSettings } from "@/contexts/LayoutSettingsContext";
import { MORE_LAYOUTS } from "@/lib/keyLegendsSetting";
import { requestMoreLayouts, requestSettingsSection } from "@/layout/SecondarySidebar/Panels/settings/anchor";

/**
 * What a Key legends select beside the key pickers does with a choice: sets the layout, or, for
 * "More…", opens Settings at Key legends with the list of every other layout open.
 */
export function useChooseKeyLegends(): (value: string) => void {
    const { setInternationalLayout } = useLayoutSettings();
    const panels = useOptionalPanels();
    return useCallback((value: string) => {
        if (value !== MORE_LAYOUTS || !panels) {
            if (value === MORE_LAYOUTS) return;
            setInternationalLayout(value);
            return;
        }
        requestSettingsSection("appearance");
        requestMoreLayouts();
        panels.setActivePanel("settings");
        panels.openDetails();
        panels.setPanelToGoBack(null);
        panels.setItemToEdit(null);
    }, [setInternationalLayout, panels]);
}
