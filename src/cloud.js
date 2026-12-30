// Real accounts live on AWS. The AWS build replaces this file with aws/cloud.js; everywhere else there are only
// demo accounts, so every call here says so.
export const available = false;
export const ready = Promise.resolve();
export const user = () => null;
export const unreachable = () => false;
const none = () => { throw new Error('Accounts are only available on quantatracker.com.'); };
export const signInUrl = none;
export const signOut = async () => none();
export const loadAccount = async () => null;
export const saveAccount = async () => none();
export const loadTeams = async () => ({});
export const saveTeam = async () => none();
export const deleteTeam = async () => none();
export const loadGames = async () => ({});
export const addGames = async () => none();
export const changeGame = async () => none();
export const deleteGame = async () => none();
