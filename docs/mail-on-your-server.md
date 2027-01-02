# Mail for your own domain on this server

Qowdi can receive and send mail for a domain by itself. Each agent then has its own address. Open *Settings, Mailboxes, Your own domain* and choose *On this server*. The app shows the records for your domain and looks whether they are there.

## You already have mail on your domain

That stays as it is. Your agents get a name of their own, such as `agents.example.com`, with its own records. The MX record of `example.com` does not change, so `you@example.com` keeps working where it works now.

An agent can also have an address on `example.com` itself, next to those of people. Your present mail server then forwards that one address:

| Mail to | is forwarded to |
| --- | --- |
| `robin@example.com` | `robin@agents.example.com` |

Choose a name nobody uses yet. When your mail server sends a code to confirm the forwarding, the agent gets it.

## The records

An example for `example.com`, with agents on `agents.example.com` and the public address `203.0.113.24`. Copy the real values from the app.

| Type | Name | Value |
| --- | --- | --- |
| A | `mail.agents.example.com` | `203.0.113.24` |
| MX, priority 10 | `agents.example.com` | `mail.agents.example.com` |
| TXT (SPF) | `agents.example.com` | `v=spf1 mx ~all` |
| TXT (DKIM) | `qowdi._domainkey.agents.example.com` | `v=DKIM1; k=rsa; p=…` |
| TXT (DMARC) | `_dmarc.agents.example.com` | `v=DMARC1; p=quarantine` |
| TXT (DKIM) | `qowdi._domainkey.example.com` | the same key, only for agents with an address on `example.com` |
| PTR | `203.0.113.24` | `mail.agents.example.com`, set by your internet provider |

- **SPF.** A name may have only one SPF record. When there is one already, the app shows that record with `mx` added: change it, do not add a second one. The SPF record of `example.com` itself can stay as it is, because Qowdi sends with a return address on `agents.example.com` and signs for `example.com` with its own key.
- **Another mail server for sending.** Then the SPF record depends on that provider, and Qowdi shows no SPF or PTR record.
- **Only receive.** Then A and MX are enough.

## Let mail through

- Forward port 25 in your router to this computer.
- A Cloudflare tunnel does not carry mail, and neither does a record with the orange cloud. Set the mail name to *DNS only*.
- Many home connections do not let mail out on port 25, and some do not let it in either. The app checks the way out. The way in can only be shown by a real mail: send one from your normal address to `postmaster@agents.example.com`, and the app shows when it arrives.
- On Linux a normal user may not use port 25. The app then shows the one command that allows it. Never run Qowdi as root.
- When your public address changes, the app shows that the A record is not right any more. It does not change your DNS.

## Settings

In `config.json`, only needed when the standard does not fit:

```json
{ "mail": { "port": 25, "host": "mail.agents.example.com", "ip": "203.0.113.24" } }
```

`port` is where Qowdi listens, `host` the name of the mail server, and `ip` the public address when it cannot be found out.

## Automatic Cloudflare routes for agent addresses

For a mailbox using Qowdi's generated Cloudflare Worker, enable Email Routing for
the sender domain and deploy that Worker once. Set these environment variables
for the Qowdi server:

| Variable | Value |
| --- | --- |
| `QOWDI_ROUTING_DOMAIN` | Exact mailbox domain, such as `agents.example.com` |
| `QOWDI_ROUTING_ZONE` | Cloudflare zone ID for `example.com` |
| `QOWDI_ROUTING_WORKER` | Name of the deployed Worker |
| `QOWDI_ROUTING_TOKEN` | API token with Email Routing Rules Write, scoped to this zone |

Keep the token in the service's secret configuration. Use **Domain** for the
mailbox, rather than **Mail on this server**. Qowdi creates or reuses the
Cloudflare rule when you assign an address to an agent. If another rule already
owns the address, Qowdi reports the conflict. Removing an address from Qowdi
makes the Worker reject mail for that address. Remove any unused rule in
Cloudflare if you need to reclaim rule capacity.
