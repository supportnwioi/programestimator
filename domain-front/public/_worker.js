// Forward every request, unchanged, to the Program Estimator Worker.
export default {
  async fetch(request, env) {
    return env.ESTIMATOR.fetch(request);
  },
};
