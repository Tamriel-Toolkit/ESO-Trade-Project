const nodemailer = require("nodemailer");
const metrics = require("./observability/metrics");

const HOUR = 60 * 60 * 1000;

function transportFrom(address) {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (!url || !["smtp:", "smtps:"].includes(url.protocol) || !url.hostname) {
        throw new Error("SMTP_URL must look like smtps://user:password@mail.example.com:465.");
    }
    const secure = url.protocol === "smtps:";
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    return nodemailer.createTransport({
        host: url.hostname, port: Number(url.port) || (secure ? 465 : 587), secure,
        requireTLS: !secure && !local,
        auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    });
}

/** Sends plain text emails. Without SMTP_URL, ready is false and nothing can be sent. */
function createMailer({ url, from, transport = url && transportFrom(url), retryMs = [2000, 8000], maxPerHour = 200, now = Date.now }) {
    if (transport && !from) throw new Error("MAIL_FROM must be set when SMTP_URL is, such as ESO Marketplace <no-reply@example.com>.");
    let sent = [];

    async function send(message) {
        if (!transport) throw new Error("Email is not set up.");
        sent = sent.filter(time => time > now() - HOUR);
        if (sent.length >= maxPerHour) {
            metrics.count("emails_total", { result: "limited" });
            console.error("Email not sent: the hourly limit was reached.");
            throw new Error("The hourly email limit was reached.");
        }
        sent.push(now());
        for (let attempt = 0; ; attempt++) {
            try {
                await transport.sendMail({ from, ...message });
                metrics.count("emails_total", { result: "sent" });
                return;
            } catch (error) {
                // A 5xx answer is a refusal, so asking again won't help. The error can name the recipient, so only its code is logged.
                if (error.responseCode >= 500 || attempt >= retryMs.length) {
                    metrics.count("emails_total", { result: "failed" });
                    console.error(`Email not sent: ${error.code || "unknown"} ${error.responseCode || ""}`.trim());
                    throw new Error("The email could not be sent.");
                }
                await new Promise(resolve => setTimeout(resolve, retryMs[attempt]));
            }
        }
    }
    return { ready: Boolean(transport), send };
}

module.exports = { createMailer };
