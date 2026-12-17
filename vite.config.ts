import { defineConfig } from "vite";

export default defineConfig({
	root: "src/main",
	publicDir: "../../public",
	build: {
		outDir: "../../dist",
		emptyOutDir: true,
		// Scalar, with its own Vue, is one chunk of about 4.1 MB (1.2 MB gzipped)
		chunkSizeWarningLimit: 4500,
		// the licences of the bundled packages, whose notices the minified code no longer carries
		license: { fileName: "third-party-licenses.md" },
	},
	base: "./",
	server: {
		port: 8091,
	},
	define: {
		APP_VERSION: JSON.stringify(process.env.npm_package_version),
		// Vue's compile-time flags, for Scalar's Vue: the Options API stays on in case Scalar's
		// components use it; no devtools or hydration details in production
		__VUE_OPTIONS_API__: "true",
		__VUE_PROD_DEVTOOLS__: "false",
		__VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
	},
});
