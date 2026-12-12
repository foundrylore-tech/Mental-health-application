/**
 * Runs synchronously in <head> before first paint to prevent a theme flash.
 * Static string, no user input is interpolated into it.
 * Keep the storage key in sync with `THEME_STORAGE_KEY` in `theme.ts`.
 */
export const themeInitScript = `(function(){try{var k="kalma-theme";var p=localStorage.getItem(k);if(p!=="light"&&p!=="dark"&&p!=="system"){p="system"}var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;if(d){r.classList.add("dark")}r.style.colorScheme=d?"dark":"light"}catch(e){}})();`;
