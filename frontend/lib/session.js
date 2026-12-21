// tells other open tabs that something changed
// "session" = login/logout, "account" = settings or profile changed

const NAME = "learnlens";

// random id so a tab ignores its own messages
const TAB_ID = Math.random().toString(36).slice(2);

let sender = null;

export function announce(change) {
  if (typeof BroadcastChannel === "undefined") return;
  if (sender === null) {
    sender = new BroadcastChannel(NAME);
  }
  sender.postMessage({ from: TAB_ID, change: change });
}

// calls onChange when another tab announces a change, returns a stop function
export function listenForChanges(onChange) {
  if (typeof BroadcastChannel === "undefined") {
    return function () {};
  }
  const channel = new BroadcastChannel(NAME);
  channel.onmessage = function (event) {
    if (event.data && event.data.from !== TAB_ID) {
      onChange(event.data.change);
    }
  };
  return function () {
    channel.close();
  };
}
