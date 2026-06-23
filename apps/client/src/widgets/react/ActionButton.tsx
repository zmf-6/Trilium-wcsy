import { HTMLAttributes } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { CommandNames } from "../../components/app_context";
import keyboard_actions from "../../services/keyboard_actions";
import { isMobile } from "../../services/utils";
import { useStaticTooltip } from "./hooks";

export interface ActionButtonProps extends Pick<HTMLAttributes<HTMLButtonElement>, "onClick" | "onAuxClick" | "onContextMenu" | "style"> {
    text: string;
    titlePosition?: "top" | "right" | "bottom" | "left";
    icon: string;
    className?: string;
    triggerCommand?: CommandNames;
    noIconActionClass?: boolean;
    frame?: boolean;
    active?: boolean;
    disabled?: boolean;
}

const cachedIsMobile = isMobile();

export default function ActionButton({ text, icon, className, triggerCommand, titlePosition, noIconActionClass, frame, active, disabled, ...restProps }: ActionButtonProps) {
    console.log(text,'ActionButton')
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [ keyboardShortcut, setKeyboardShortcut ] = useState<string[]>();
    const showLabelBelow = titlePosition === "right"; // 垂直布局时显示在下方

    useStaticTooltip(buttonRef, {
        title: keyboardShortcut?.length ? `${text} (${keyboardShortcut?.join(",")})` : text,
        placement: titlePosition ?? "bottom",
        fallbackPlacements: [ titlePosition ?? "bottom" ],
        trigger: cachedIsMobile ? "focus" : "hover focus",
        animation: false
    });

    useEffect(() => {
        if (triggerCommand) {
            keyboard_actions.getAction(triggerCommand, true).then(action => setKeyboardShortcut(action?.effectiveShortcuts));
        }
    }, [triggerCommand]);

    // return <button
    //     ref={buttonRef}
    //     class={`${className ?? ""} ${!noIconActionClass ? "icon-action" : "btn"} ${icon} ${frame ? "btn btn-primary" : ""} ${disabled ? "disabled" : ""} ${active ? "active" : ""}`}
    //     data-trigger-command={triggerCommand}
    //     disabled={disabled}
    //     {...restProps}
    // />;
    return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <button
                ref={buttonRef}
                class={`${className ?? ""} ${!noIconActionClass ? "icon-action" : "btn"} ${icon} ${frame ? "btn btn-primary" : ""} ${disabled ? "disabled" : ""} ${active ? "active" : ""}`}
                data-trigger-command={triggerCommand}
                disabled={disabled}
                {...restProps}
            />
            {showLabelBelow && (
                <span style={{ 
                    fontSize: "10px", 
                    marginTop: "2px", 
                    textAlign: "center", 
                    maxWidth: "60px", 
                    overflow: "hidden", 
                    textOverflow: "ellipsis", 
                    whiteSpace: "nowrap" 
                }}>
                    {text}
                </span>
            )}
        </div>
    );
}
