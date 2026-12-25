let currentMode = 'light';

export function setColorsMode(mode) {
  currentMode = mode === 'dark' ? 'dark' : 'light';
}

// Theme-aware Colors: in dark mode, white surfaces -> pure black, text (black) -> white
const Colors = new Proxy({}, {
  get(_, prop) {
    switch (prop) {
      case 'white':
        return currentMode === 'dark' ? '#1a1a1a' : '#ffffff';
      case 'black':
        return currentMode === 'dark' ? '#ffffff' : '#000000';
      case 'lightmode':
        return currentMode === 'dark' ? '#1a1a1a' : '#ffffff';
      case 'darkmode':
        return '#000000';
      case 'primary':
        return '#2a9d8f';
      case 'primaryshadow':
        return '#258D80';
      case 'yellow':
        return '#e9c46a';
      case 'yellowshadow':
        return '#d4b15f';
      case 'orange':
        return '#f4a261';
      case 'orangeshadow':
        return '#dd8f50';
      case 'red':
        return '#e76f51';
      case 'redshadow':
        return '#cf6348';
      case 'grey':
        return '#cccccc';
      case 'greyshadow':
        return '#B7B7B7';
      case 'darkgrey':
        return '#606060';
      case 'green':
        return '#50C878';
      case 'greenshadow':
        return '#46B06A';
      case 'purple':
        return '#9b59b6';
      case 'purpleshadow':
        return '#8748a2';
      case 'pink':
        return '#ff7f9a';
      case 'pinkshadow':
        return '#e36782';
      case 'blue':
        return '#3a82c6';
      case 'blueshadow':
        return '#317aa8';
      case 'indigo':
        return '#5c6bc0';
      case 'indigoshadow':
        return '#4a58a8';
      case 'cyan':
        return '#17a2b8';
      case 'cyanshadow':
        return '#138496';
      case 'magenta':
        return '#d6336c';
      case 'magentashadow':
        return '#b22855';
      case 'lime':
        return '#8bc34a';
      case 'limeshadow':
        return '#729e3d';
      case 'teal':
        return '#00897b';
      case 'tealshadow':
        return '#00695c';
      // Always-pure white for elements that must remain white regardless of theme
      case 'pureWhite':
        return '#ffffff';
      default:
        return undefined;
    }
  }
});

export default Colors;