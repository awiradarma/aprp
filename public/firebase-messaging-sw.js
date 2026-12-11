importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-messaging-compat.js');

const params = new URLSearchParams(self.location.search);

firebase.initializeApp({
    apiKey: params.get('apiKey') || '',
    projectId: params.get('projectId') || '',
    messagingSenderId: params.get('messagingSenderId') || '',
    appId: params.get('appId') || '',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
    const notificationTitle = payload.notification?.title || 'New Prayer Update';
    const notificationOptions = {
        body: payload.notification?.body || '',
        icon: '/icon-192x192.png',
        tag: 'praynow-alert',
        renotify: true,
    };

    self.registration.showNotification(notificationTitle, notificationOptions);

    if ('setAppBadge' in self.navigator) {
        self.navigator.setAppBadge(1).catch(() => {});
    }
});
