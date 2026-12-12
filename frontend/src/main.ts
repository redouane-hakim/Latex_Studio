import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Élément #app introuvable dans index.html');
}

if (location.hash.startsWith('#session=')) {
  void import('./components/Collaboration.svelte').then(({ default: Shared }) =>
    mount(Shared, { target }),
  );
} else {
  mount(App, { target });
}
