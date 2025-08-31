// public/app.js
(() => {
  const $ = (sel) => document.querySelector(sel);
  const usernameEl = $("#username");
  const roomEl = $("#room");
  const joinBtn = $("#joinBtn");
  const roomNameEl = $("#roomName");
  const userListEl = $("#userList");
  const messagesEl = $("#messages");
  const typingEl = $("#typing");
  const sendForm = $("#sendForm");
  const textInput = $("#textInput");

  let ws = null;
  let me = { user: "", room: "" };
  let typingTimer = null;
  let connected = false;

  function connect() {
    if (!me.user || !me.room) return;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const wsUrl = `${scheme}://${location.host}/ws`;
    ws = new WebSocket(wsUrl);

    ws.addEventListener("open", () => {
      connected = true;
      document.body.classList.add("connected");
      ws.send(
        JSON.stringify({ type: "join", room: me.room, user: me.user })
      );
    });

    ws.addEventListener("message", (evt) => {
      try {
        const data = JSON.parse(evt.data);
        handleEvent(data);
      } catch (e) {}
    });

    ws.addEventListener("close", () => {
      connected = false;
      document.body.classList.remove("connected");
      // Optional: simple auto-reconnect after 1.5s
      setTimeout(() => {
        if (me.user && me.room) connect();
      }, 1500);
    });
  }

  function handleEvent(ev) {
    if (ev.type === "system") {
      if (Array.isArray(ev.users)) renderUsers(ev.users);
      appendSystem(ev.text);
      roomNameEl.textContent = `#${me.room}`;
    } else if (ev.type === "chat") {
      appendMessage(ev.user, ev.text);
    } else if (ev.type === "typing") {
      typingEl.textContent = `${ev.user} is typing…`;
    } else if (ev.type === "stop_typing") {
      typingEl.textContent = "";
    }
  }

  function renderUsers(users) {
    userListEl.innerHTML = "";
    users.forEach((u) => {
      const li = document.createElement("li");
      li.textContent = u;
      userListEl.appendChild(li);
    });
  }

  function appendSystem(text) {
    const li = document.createElement("li");
    li.className = "system";
    li.textContent = text;
    messagesEl.appendChild(li);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendMessage(user, text) {
    const li = document.createElement("li");
    const msg = document.createElement("div");
    const meta = document.createElement("div");
    li.appendChild(msg);

    msg.className = "message";
    if (user === me.user) msg.classList.add("me");

    meta.className = "meta";
    meta.textContent = user === me.user ? "You" : user;

    const body = document.createElement("div");
    body.textContent = text;
    msg.appendChild(meta);
    msg.appendChild(body);

    messagesEl.appendChild(li);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function startTyping() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "typing", room: me.room, user: me.user }));
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(stopTyping, 1500);
  }

  function stopTyping() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "stop_typing", room: me.room, user: me.user }));
  }

  // Join button
  joinBtn.addEventListener("click", () => {
    const user = usernameEl.value.trim() || "guest";
    const room = roomEl.value.trim() || "lobby";
    me = { user, room };
    connect();
  });

  // Send message
  sendForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = textInput.value.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "chat", room: me.room, user: me.user, text }));
    textInput.value = "";
    stopTyping();
  });

  textInput.addEventListener("input", startTyping);
})();
