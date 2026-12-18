"use client";
import Link from "next/link";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Bell, LifeBuoy, Settings, Undo2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/** The avatar opens the account menu (name, settings, notifications, help, back to the overview). */
export function AccountMenu({ unread }: { unread: number }) {
  const { d } = useI18n();
  const [open, setOpen] = useState(false);
  const initials = d.nav.profileName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const items: [string, string, typeof Bell, string?][] = [
    ["/app/more/settings", d.more.settings.title, Settings],
    ["/app/more/notifications", d.nav.notifications, Bell, unread ? String(unread) : undefined],
    ["/app/more/help", d.more.help.title, LifeBuoy],
  ];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="kh-profile" aria-label={`${d.nav.profile}: ${d.nav.profileName}`}><span aria-hidden>{initials}</span></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="fs-pop am-pop" align="end" sideOffset={10} collisionPadding={12}>
          <div className="am-who"><span className="am-av" aria-hidden>{initials}</span><span><b>{d.nav.profileName}</b><small>{d.nav.profile}</small></span></div>
          <ul className="fs-list">
            {items.map(([href, label, Icon, badge]) => (
              <li key={href}>
                <Link href={href} className="fs-act fs-sys" onClick={() => setOpen(false)}><Icon aria-hidden />{label}{badge && <span className="am-badge num">{badge}</span>}</Link>
              </li>
            ))}
          </ul>
          <div className="fs-foot">
            <Link href="/" className="fs-act fs-sys" onClick={() => setOpen(false)}><Undo2 aria-hidden />{d.nav.backToOverview}</Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
