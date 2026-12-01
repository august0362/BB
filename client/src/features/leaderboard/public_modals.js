/* Shared public Guild / Team modal openers decoupled from leaderboard_view to break cycles. */
export function openPublicGuild(ui,guildId) {
  if(ui.disposed||!Number.isSafeInteger(Number(guildId))||Number(guildId)<=0)return;
  ui.confirm('Thông tin Guild','',null,{kind:'rank-guild-info',guildId:Number(guildId)});
  ui.queryServer('rankGuildInfo','cGuildInfo.php',{gid:Number(guildId)},true);
}
export function openPublicTeam(ui,teamId,backGuildId=0) {
  if(ui.disposed||!Number.isSafeInteger(Number(teamId))||Number(teamId)<=0)return;
  ui.confirm('Thông tin đội','',null,{kind:'rank-team-info',teamId:Number(teamId),backGuildId});
  ui.queryServer('rankTeamInfo','cTeamInfo.php',{tid:Number(teamId)},true);
  ui.queryServer('rankTeamMembers','cTeamMember.php',{tid:Number(teamId)},true);
}
