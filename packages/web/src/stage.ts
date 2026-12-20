/** Stage screen for the band and the preacher: /stage (see stage/StageApp.svelte). */
import { mount } from 'svelte';
import '@fontsource-variable/inter';
import StageApp from './stage/StageApp.svelte';

mount(StageApp, { target: document.getElementById('screen')! });
