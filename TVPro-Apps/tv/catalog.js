(function(root){
  "use strict";
  function parse(raw,base){
    if(!/^\s*\uFEFF?#EXTM3U/.test(raw)||raw.indexOf("#EXT-X-TARGETDURATION")>=0)throw Error("invalid playlist");
    var result=[],pending=null,lines=raw.split(/\r?\n/),i,l,m,j,quoted,u,p,kind;
    for(i=0;i<lines.length;i++){
      l=lines[i].trim();
      if(l.indexOf("#EXTINF:")===0){
        quoted=false;for(j=0;j<l.length;j++){if(l.charAt(j)==='"')quoted=!quoted;if(l.charAt(j)===','&&!quoted)break;}
        m=l.match(/group-title="([^"]*)"/i);pending={name:l.slice(j+1)||"Untitled",group:m?m[1]:"",logo:(l.match(/tvg-logo="([^"]*)"/i)||[])[1]||""};
      }else if(pending&&l&&l.charAt(0)!=="#"){
        try{u=new URL(l,base);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password){
          p=u.pathname.toLowerCase();kind=p.indexOf("/series/")>=0||/S\d{1,2}E\d{1,3}/i.test(pending.name)?"series":p.indexOf("/movie/")>=0||/\.(mp4|mkv|avi|mov|m4v)$/.test(p)?"movie":"live";
          var logo="";try{var art=new URL(pending.logo,base);if(pending.logo&&art.protocol==="https:"&&!art.username&&!art.password)logo=art.href;}catch(ignore){}
          result.push({name:pending.name,group:pending.group,url:u.href,kind:kind,logo:logo});
        }}catch(e){}pending=null;
      }
    }
    if(!result.length)throw Error("empty playlist");return result;
  }
  function xtream(server,user,pass){
    var u=new URL(server);if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error("bad URL");
    return u.origin+"/get.php?username="+encodeURIComponent(user)+"&password="+encodeURIComponent(pass)+"&type=m3u_plus&output=ts";
  }
  var api={parse:parse,xtream:xtream};if(typeof module!=="undefined")module.exports=api;else root.Catalog=api;
}(this));
