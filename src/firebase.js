const firebaseConfig = {
    apiKey: "AIzaSyChmfVPnoZmJQZfjX9NmZpAs82Uyih-WCo",
    authDomain: "globalchat-ec294.firebaseapp.com",
    projectId: "globalchat-ec294",
    storageBucket: "globalchat-ec294.appspot.com",
    messagingSenderId: "1068571603548",
    appId: "1:1068571603548:web:c9d2d2f259309c41fc2c99"
};

firebase.initializeApp(firebaseConfig);
window.db = firebase.firestore();
window.auth = firebase.auth();
window.storage = firebase.storage();
window.firebaseNS = firebase;
