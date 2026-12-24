import { promises as dns } from "node:dns";

// short list of well known temporary inbox services
const DISPOSABLE_DOMAINS = [
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "sharklasers.com",
  "grr.la",
  "10minutemail.com",
  "10minutemail.net",
  "20minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "tempmailo.com",
  "tempail.com",
  "tempinbox.com",
  "throwawaymail.com",
  "yopmail.com",
  "yopmail.net",
  "yopmail.fr",
  "trashmail.com",
  "trashmail.net",
  "trashmail.de",
  "getnada.com",
  "nada.email",
  "dispostable.com",
  "maildrop.cc",
  "fakeinbox.com",
  "mintemail.com",
  "mohmal.com",
  "emailondeck.com",
  "spamgourmet.com",
  "burnermail.io",
  "moakt.com",
  "mailnesia.com",
  "mytemp.email",
  "discard.email",
  "discardmail.com",
  "spambox.us",
  "spam4.me",
  "mailcatch.com",
  "inboxkitten.com",
  "harakirimail.com",
  "33mail.com",
  "anonbox.net",
  "emailfake.com",
  "fakemail.net",
  "fakemailgenerator.com",
  "tmail.ws",
  "tmpmail.org",
  "tmpmail.net",
  "mail.tm",
  "1secmail.com",
  "1secmail.org",
  "1secmail.net",
  "owlymail.com",
  "dropmail.me",
  "mailtemp.net",
  "mailforspam.com",
  "linshiyouxiang.net",
  "tempr.email",
  "emltmp.com",
];

export function emailDomain(email: string) {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

export function isDisposable(email: string) {
  return DISPOSABLE_DOMAINS.includes(emailDomain(email));
}

// same key for asha+1@gmail.com, a.s.h.a@gmail.com and asha@gmail.com
export function emailKey(email: string) {
  const lower = email.toLowerCase();
  let name = lower.slice(0, lower.lastIndexOf("@"));
  let domain = emailDomain(lower);

  name = name.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") {
    name = name.replaceAll(".", "");
    domain = "gmail.com";
  }
  return `${name}@${domain}`;
}

// checks MX records, then the A record. If the dns check fails we allow the sign up.
export async function domainCanReceiveMail(domain: string) {
  try {
    const list = await dns.resolveMx(domain);
    // a single "." server means the domain never receives email
    for (const server of list) {
      if (server.exchange !== "" && server.exchange !== ".") return true;
    }
    return false;
  } catch (error) {
    if ((error as { code?: string }).code === "ENODATA") {
      try {
        const list2 = await dns.resolve4(domain);
        return list2.length > 0;
      } catch (err) {
        return (
          (err as { code?: string }).code !== "ENOTFOUND" &&
          (err as { code?: string }).code !== "ENODATA"
        );
      }
    }
    return (error as { code?: string }).code !== "ENOTFOUND";
  }
}
