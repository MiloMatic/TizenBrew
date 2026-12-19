import { createContext } from 'preact';
import { useReducer, useMemo } from 'preact/hooks';

const initialState = {
    sharedData: {
        debugStatus: {
            rwiDebug: false,
            webDebug: false,
            appDebug: false,
            tizenDebug: false
        },
        connected: false,
        modules: null,
        state: null,
        updateInfo: null,
        updateStatus: null,
        launchingModule: null,
        error: {
            message: null,
            args: null,
            disappear: false
        }
    },
    toast: null,
    modal: null,
    client: null
};

function reducer(state, action) {
    switch (action.type) {
        case 'SET_SHARED_DATA':
            return { ...state, sharedData: action.payload };
        case 'SET_CLIENT':
            return { ...state, client: action.payload };
        case 'SET_CONNECTED':
            return { ...state, sharedData: { ...state.sharedData, connected: action.payload } };
        case 'SET_MODULES':
            return { ...state, sharedData: { ...state.sharedData, modules: action.payload } };
        case 'SET_DEBUG_STATUS':
            return { ...state, sharedData: { ...state.sharedData, debugStatus: action.payload } };
        case 'MERGE_DEBUG_STATUS':
            return {
                ...state,
                sharedData: {
                    ...state.sharedData,
                    debugStatus: { ...state.sharedData.debugStatus, ...action.payload }
                }
            };
        case 'SET_STATE':
            return { ...state, sharedData: { ...state.sharedData, state: action.payload } };
        case 'SET_ERROR':
            return { ...state, sharedData: { ...state.sharedData, error: action.payload } };
        case 'SET_UPDATE_INFO':
            return { ...state, sharedData: { ...state.sharedData, updateInfo: action.payload } };
        case 'SET_UPDATE_STATUS':
            return { ...state, sharedData: { ...state.sharedData, updateStatus: action.payload } };
        case 'SET_LAUNCHING_MODULE':
            return { ...state, sharedData: { ...state.sharedData, launchingModule: action.payload } };
        case 'SHOW_TOAST':
            return { ...state, toast: { id: Date.now(), ...action.payload } };
        case 'CLEAR_TOAST':
            return { ...state, toast: null };
        case 'OPEN_MODAL':
            return { ...state, modal: action.payload };
        case 'CLOSE_MODAL':
            return { ...state, modal: null };
        default:
            return state;
    }
}

export const GlobalStateContext = createContext();

export function GlobalStateProvider({ children }) {
    const [state, dispatch] = useReducer(reducer, initialState);
    const value = useMemo(() => ({ state, dispatch }), [state, dispatch]);

    return (
        <GlobalStateContext.Provider value={value}>
            {children}
        </GlobalStateContext.Provider>
    );
}
