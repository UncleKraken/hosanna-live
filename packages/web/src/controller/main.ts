import { mount } from 'svelte';
import '@fontsource-variable/inter';
import './app.css';
import '../lib/fonts';
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
