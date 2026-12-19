import { render } from 'preact';
import './index.css';
import App from './app.jsx';
import { GlobalStateProvider } from './components/ClientContext.jsx';
import { init } from '@noriginmedia/norigin-spatial-navigation';

if (!window.__TM_APP_MOUNTED__) {
    window.__TM_APP_MOUNTED__ = true;

    init({
        useGetBoundingClientRect: true
    });

    window.shouldDisableAutoLaunch = false;

    try {
        const savedUA = localStorage.getItem('userAgent');
        if (savedUA && typeof tizen !== 'undefined' && tizen.websetting) {
            tizen.websetting.setUserAgentString(savedUA);
        }
    } catch (e) {}

    try {
        if (typeof tizen !== 'undefined' && tizen.tvinputdevice) {
            const keys = ['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'];
            for (let i = 0; i < keys.length; i++) {
                try {
                    tizen.tvinputdevice.registerKey(keys[i]);
                } catch (err) {}
            }
        }
    } catch (e) {}

    render(
        <GlobalStateProvider>
            <App />
        </GlobalStateProvider>,
        document.getElementById('app')
    );
}
