# Privacy

%APP% has no accounts, no advertising and no email addresses. This page says
what the server keeps, who sees it, and how to remove it. If you use a copy that
someone else runs, that person can read what is stored there.

## What is stored

| What | Why |
|---|---|
| The group: its name, the names people chose, sites, colonies, queens, boxes, tags, inspections, treatments and notes | These are your records |
| Your phone number and beekeeper registration number, if you enter them in Settings | To print them on labels, where anyone at the hive can read them |
| The registration number of a beekeeper you sold or gave a colony to, if you enter it | To show who has the colony now |
| The location of a site, rounded to 0.1 degrees (about 11 km) | For the forecast and the seasons. You can leave it out |
| Photos you add, without the location and other details a camera puts in the file | To show them with the record they belong to |
| A random number for each phone, next to what it recorded | So the group's activity shows which phone did what |
| If you turn on notifications: the address your browser's push service gives, and the browser's name | To send them |

Your phone keeps a copy of the group, so it works without reception. The phone's
location is read only when you tap **Use my location**, and it is rounded before
it leaves the phone.

## Who can see it

- **Anyone with the group's link** can read and change the group. Share it only
  with people who look after the hives.
- **Someone who scans a tag** sees nothing about the colony, unless their phone
  already has the group or the group has turned on **Join by scanning a tag**.
- **Webhooks and API tokens** give data to the services your group chooses.

## Who else gets something

- [Open-Meteo](https://open-meteo.com/) gives the weather. The server sends it
  the rounded location of a site and nothing else. Your phone never contacts it.
- Your browser's push service (from Google, Mozilla, Apple or Microsoft) passes
  on notifications if you turn them on. Their content is encrypted.
- Page views are counted only if the operator of this server turned that on, and
  then without group or tag addresses.

The server uses your internet address for a short time, in memory, to limit
repeated requests. The operator's hosting may keep its own logs.

## Removing it

- **A group:** Settings, **Export or delete**, then **Delete group**. Nobody can open it from then on,
  and it is erased 30 days later. An operator can turn this button off, so ask
  them if you do not see it.
- **A site's location:** open the site and choose **Remove the location**.
- **A photo:** open it and choose **Delete photo**. Its file is removed as soon as
  the phone reaches the server.
- **This phone's copy:** clear the site data for this address in your browser.
- **Notifications:** turn them off in Settings, **Notifications**.

You can take your records with you: Settings, **Export or delete**, then **Download group file**.
