/// <reference types="vite/client" />

declare const APP_VERSION: string;

interface ImportMetaEnv {
	/** The URL of the site configuration, overriding the default for the mode. */
	readonly VITE_CONFIG_URL?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
