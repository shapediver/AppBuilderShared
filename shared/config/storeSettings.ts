/**
 * devtools settings for zustand
 * @see https://github.com/pmndrs/zustand#redux-devtools
 */
export const devtoolsSettings = {
	// Development builds only: with the Redux DevTools extension installed,
	// every store update is serialized, which can freeze a production page
	// whose stores hold viewer objects.
	enabled: import.meta.env.DEV,
};
