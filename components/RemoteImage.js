import React, { useEffect, useState } from 'react';
import { View, Image, ActivityIndicator, Platform } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

// Wikimedia (and some other hosts) reject requests whose User-Agent is a bare
// library string. Android's image loader sends "okhttp/x.y" and gets a 403, so
// story images never appeared there. Browsers set their own UA (and forbid
// overriding it), so the header is only sent on native.
const USER_AGENT = 'KubayaApp/1.0 (https://YOUR-APP-WEBSITE.example)';

export const remoteImageSource = (uri) =>
  Platform.OS === 'web' ? { uri } : { uri, headers: { 'User-Agent': USER_AGENT } };

// Wikimedia builds a thumbnail on first request, which can take several
// seconds. Fetching the upcoming lesson images early warms its cache so they
// show quickly when the learner reaches them.
export const warmRemoteImages = (uris) => {
  if (Platform.OS === 'web') return;
  [...new Set(uris.filter(Boolean))].forEach((uri) => {
    fetch(uri, { headers: { 'User-Agent': USER_AGENT } }).catch(() => {});
  });
};

// Image with a spinner while loading and an icon if it fails.
export default function RemoteImage({ uri, style, resizeMode = 'cover', color = '#999', backgroundColor }) {
  const [status, setStatus] = useState('loading');

  useEffect(() => { setStatus('loading'); }, [uri]);

  return (
    <View style={[style, { backgroundColor, overflow: 'hidden' }]}>
      {status !== 'error' && (
        <Image
          source={remoteImageSource(uri)}
          resizeMode={resizeMode}
          style={{ width: '100%', height: '100%' }}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
        />
      )}
      {status !== 'loaded' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          {status === 'loading'
            ? <ActivityIndicator color={color} />
            : <MaterialCommunityIcons name="image-off-outline" size={32} color={color} />}
        </View>
      )}
    </View>
  );
}
