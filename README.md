# Emecho

Emecho is a responsive static website for finding nearby garages, roadside assistance, vehicle servicing, EV charging, and auto parts for two-wheelers, passenger vehicles, electric vehicles, commercial fleets, and agricultural/heavy vehicles.

## Run locally

Open `index.html` in a browser, or serve the project root with a static file server. For example:

```sh
python -m http.server 8000
```

The on-page directory lets visitors choose a service and vehicle type. It uses community-contributed OpenStreetMap data: Nominatim finds the entered location, the Overpass API retrieves nearby auto businesses, and Leaflet displays results on an OpenStreetMap tile layer. Results, map, and OpenStreetMap attribution stay on the Emecho page.

Location searches are sent to OpenStreetMap services and are not stored by this site. Vehicle compatibility is inferred from community tags when present; businesses may not list every vehicle they service. Coverage and opening hours may be incomplete or out of date. The browser's current-location feature requires permission and a secure context (HTTPS, or localhost). The public OpenStreetMap services are community resources and do not provide Emecho with live availability or roadside dispatch.

Garage and retailer partnership links open an email to `emecho.official@gmail.com`.
