const PAGE_SIZE = 30;
function data(){
    return {
        roomExists: false,
        createOrJoin: 'create',
        userName: "",
        userUid: "",
        roomName: "",
        roomId: "",
        message: "",
        chats: [],
        lastVisible: null,
        hasMore: false,
        typingUsers: [],
        onlineCount: 0,
        searchQuery: "",
        uploading: false,
        reactionsEmoji: ['👍','❤️','😂','😮','😢','🔥'],
        showEmojiPickerFor: null,
        unsubMessages: null,
        unsubTyping: null,
        unsubMembers: null,
        presenceTimer: null,
        typingTimer: null,

        get filteredChats(){
            const q = this.searchQuery.trim().toLowerCase();
            if(!q) return this.chats;
            return this.chats.filter(c => (c.text||'').toLowerCase().includes(q));
        },

        async ensureAuth(){
            if(!auth.currentUser){
                await auth.signInAnonymously();
            }
            this.userUid = auth.currentUser.uid;
        },

        async createRoom(){
            if(this.userName.trim()=='' || this.roomName.trim()=='') return;
            await this.ensureAuth();
            let newRoom = { name: this.roomName, createdAt: firebaseNS.firestore.FieldValue.serverTimestamp(), createdBy: this.userUid };
            let room = await db.collection("rooms").add(newRoom);
            this.roomId = room.id;
            this.roomExists = true;
            await this.createUser();
            await this.getChats();
            this.startListeners();
        },

        async joinRoom(){
            if(this.userName.trim()=='' || this.roomId.trim()=='') return;
            await this.ensureAuth();
            let room = await db.collection("rooms").doc(this.roomId).get();
            if(!room.exists){ alert("No such room exists!"); return; }
            this.roomName = room.data().name;
            this.roomExists = true;
            await this.createUser();
            await this.getChats();
            this.startListeners();
        },

        async createUser(){
            await db.collection("rooms").doc(this.roomId).collection("members").doc(this.userUid).set({
                name: this.userName,
                joinedAt: firebaseNS.firestore.FieldValue.serverTimestamp(),
                lastSeen: firebaseNS.firestore.FieldValue.serverTimestamp(),
                online: true
            }, {merge:true});
        },

        async sendMessage(){
            if(!this.message.trim()) return;
            let newMessage = {
                text: this.message,
                senderName: this.userName,
                senderId: this.userUid,
                type: 'text',
                time: firebaseNS.firestore.FieldValue.serverTimestamp(),
                reactions: {}
            };
            await db.collection("rooms").doc(this.roomId).collection("messages").add(newMessage);
            this.message = "";
            await this.clearTyping();
        },

        async uploadFile(e){
            const file = e.target.files[0];
            if(!file) return;
            this.uploading = true;
            try{
                const path = `rooms/${this.roomId}/files/${Date.now()}_${file.name}`;
                const ref = storage.ref().child(path);
                await ref.put(file);
                const url = await ref.getDownloadURL();
                await db.collection("rooms").doc(this.roomId).collection("messages").add({
                    text: file.name,
                    senderName: this.userName,
                    senderId: this.userUid,
                    type: 'image',
                    fileUrl: url,
                    time: firebaseNS.firestore.FieldValue.serverTimestamp(),
                    reactions: {}
                });
            }catch(err){ alert("Upload failed: "+err.message); }
            this.uploading = false;
            e.target.value = "";
        },

        async deleteMessage(chat){
            if(chat.senderId !== this.userUid) return;
            await db.collection("rooms").doc(this.roomId).collection("messages").doc(chat.id).delete();
        },

        async getChats(){
            const snap = await db.collection("rooms").doc(this.roomId).collection("messages")
                .orderBy("time","asc").limitToLast(PAGE_SIZE).get();
            this.chats = snap.docs.map(d => ({...d.data(), id:d.id}));
            this.lastVisible = snap.docs.length ? snap.docs[0] : null;
            if(snap.docs.length){
                const first = snap.docs[0];
                const older = await db.collection("rooms").doc(this.roomId).collection("messages")
                    .orderBy("time","asc").endBefore(first).limit(1).get();
                this.hasMore = !older.empty;
            } else {
                this.hasMore = false;
            }
            this.$nextTick(()=>this.scrollToBottom());
        },

        async loadOlder(){
            if(!this.lastVisible) return;
            const snap = await db.collection("rooms").doc(this.roomId).collection("messages")
                .orderBy("time","asc").endBefore(this.lastVisible).limitToLast(PAGE_SIZE).get();
            if(snap.empty) { this.hasMore = false; return; }
            const older = snap.docs.map(d => ({...d.data(), id:d.id}));
            this.chats = [...older, ...this.chats];
            this.lastVisible = snap.docs[0];
            const first = snap.docs[0];
            const more = await db.collection("rooms").doc(this.roomId).collection("messages")
                .orderBy("time","asc").endBefore(first).limit(1).get();
            this.hasMore = !more.empty;
        },

        startListeners(){
            if(this.unsubMessages) this.unsubMessages();
            this.unsubMessages = db.collection("rooms").doc(this.roomId).collection("messages")
                .orderBy("time","asc").limitToLast(PAGE_SIZE)
                .onSnapshot(snap => {
                    const latest = snap.docs.map(d => ({...d.data(), id:d.id}));
                    if(this.chats.length <= PAGE_SIZE){
                        this.chats = latest;
                    } else {
                        const ids = new Set(latest.map(l=>l.id));
                        const kept = this.chats.filter(c=>!ids.has(c.id));
                        this.chats = [...kept, ...latest];
                    }
                });

            if(this.unsubTyping) this.unsubTyping();
            this.unsubTyping = db.collection("rooms").doc(this.roomId).collection("typing")
                .onSnapshot(snap => {
                    const now = Date.now();
                    const names = [];
                    snap.forEach(d => {
                        if(d.id === this.userUid) return;
                        const data = d.data();
                        if(data.updatedAt && (now - data.updatedAt.toMillis()) < 6000){
                            names.push(data.name);
                        }
                    });
                    this.typingUsers = names;
                });

            if(this.unsubMembers) this.unsubMembers();
            this.unsubMembers = db.collection("rooms").doc(this.roomId).collection("members")
                .onSnapshot(snap => {
                    const now = Date.now();
                    let count = 0;
                    snap.forEach(d => {
                        const data = d.data();
                        if(data.lastSeen && (now - data.lastSeen.toMillis()) < 45000){
                            count++;
                        }
                    });
                    this.onlineCount = count;
                });

            if(this.presenceTimer) clearInterval(this.presenceTimer);
            this.presenceTimer = setInterval(() => {
                db.collection("rooms").doc(this.roomId).collection("members").doc(this.userUid).update({
                    lastSeen: firebaseNS.firestore.FieldValue.serverTimestamp()
                }).catch(()=>{});
            }, 20000);
        },

        onTyping(){
            if(this.typingTimer) return;
            this.typingTimer = setTimeout(() => { this.typingTimer = null; }, 1500);
            db.collection("rooms").doc(this.roomId).collection("typing").doc(this.userUid).set({
                name: this.userName,
                updatedAt: firebaseNS.firestore.FieldValue.serverTimestamp()
            }).catch(()=>{});
        },

        async clearTyping(){
            try { await db.collection("rooms").doc(this.roomId).collection("typing").doc(this.userUid).delete(); } catch(e){}
        },

        async toggleReaction(chat, emoji){
            const ref = db.collection("rooms").doc(this.roomId).collection("messages").doc(chat.id);
            const current = (chat.reactions && chat.reactions[emoji]) || [];
            if(current.includes(this.userUid)){
                await ref.update({ [`reactions.${emoji}`]: firebaseNS.firestore.FieldValue.arrayRemove(this.userUid) });
            } else {
                await ref.update({ [`reactions.${emoji}`]: firebaseNS.firestore.FieldValue.arrayUnion(this.userUid) });
            }
        },

        scrollToBottom(){
            const c = this.$refs.chatContainer;
            if(c) c.scrollTop = c.scrollHeight;
        }
    };
}

if('serviceWorker' in navigator){
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
