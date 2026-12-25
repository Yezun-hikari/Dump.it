window.events = [];
for (const name of ['open', 'resume', 'reminder_action']) window.dumpitNative.on(name, (payload) => window.events.push([name, payload]));
