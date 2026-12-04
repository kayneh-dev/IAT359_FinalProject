// get the list of routes for a stop
export function getStopRoutes(stop) {
  const routes = [];
  if (!stop || !stop.routes) {
    return routes;
  }

  const parts = stop.routes.split(",");
  for (let i = 0; i < parts.length; i++) {
    const route = parts[i].trim();
    if (route && !routes.includes(route)) {
      routes.push(route);
    }
  }
  return routes;
}
