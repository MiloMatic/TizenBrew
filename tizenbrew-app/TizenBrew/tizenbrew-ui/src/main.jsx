import { render } from 'preact';
import './index.css';
import App from './app.jsx';
import { GlobalStateProvider } from './components/ClientContext.jsx';
import { init } from '@noriginmedia/norigin-spatial-navigation';

init({
    debug: false,
    visualDebug: false,
    throttle: 0,
    throttleKeypresses: false
});

window.shouldDisableAutoLaunch = false;

try {
    if (localStorage.getItem('userAgent')) {
        tizen.websetting.setUserAgentString(localStorage.getItem('userAgent'));
    }
    tizen.tvinputdevice.registerKey("ColorF0Red");
    tizen.tvinputdevice.registerKey("ColorF1Green");
    tizen.tvinputdevice.registerKey("ColorF2Yellow");
    tizen.tvinputdevice.registerKey("ColorF3Blue");
} catch (e) {}

render(
    <GlobalStateProvider>
        <App />
    </GlobalStateProvider>,
    document.getElementById('app')
);
