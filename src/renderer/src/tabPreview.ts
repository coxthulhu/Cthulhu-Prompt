import './app.css'
import { mount } from 'svelte'
import TabPreview from './features/window/TabPreview.svelte'

// The native preview window only needs the shared tab button.
mount(TabPreview, { target: document.body })
