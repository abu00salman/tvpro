(function(){
  "use strict";
  var $=function(id){return document.getElementById(id);},items=[],favorites={},category="all",limit=60,current=null,paused=false,av=null,importing=false,group="",searchTimer=null,playToken=0,returnFocus=null;
  try{items=JSON.parse(localStorage.getItem("tvpro.catalog")||"[]");favorites=JSON.parse(localStorage.getItem("tvpro.favs")||"{}");}catch(e){}
  function key(item){var h=2166136261,i;for(i=0;i<item.url.length;i++)h=(h^item.url.charCodeAt(i))*16777619|0;return String(h);}
  function save(){try{localStorage.setItem("tvpro.favs",JSON.stringify(favorites));}catch(e){}}
  function visible(){var q=$("search").value.toLowerCase();return items.filter(function(i){return(category==="all"||category===i.kind||category==="fav"&&favorites[key(i)])&&(!group||group===i.group)&&(i.name+" "+i.group).toLowerCase().indexOf(q)>=0;});}
  function render(){
    var list=$("list"),data=visible();list.textContent="";$("status").textContent=items.length?data.length+" عنوان":"أضف اشتراكك للبدء.";
    data.slice(0,limit).forEach(function(item){var row=document.createElement("div"),b=document.createElement("button"),f=document.createElement("button");row.className="tile";b.className="name";var art=document.createElement("div"),title=document.createElement("strong"),sub=document.createElement("small");art.className="art "+item.kind;art.textContent=item.kind==="live"?"▣":item.kind==="movie"?"▶":"▤";if(item.logo){var img=document.createElement("img");img.alt="";img.onload=function(){art.textContent="";art.appendChild(img);};img.src=item.logo;}title.textContent=item.name;sub.textContent=item.group||({live:"بث مباشر",movie:"فيلم",series:"مسلسل"}[item.kind]);b.appendChild(art);b.appendChild(title);b.appendChild(sub);b.title=item.group;b.onclick=function(){play(item);};f.className="heart";f.textContent=favorites[key(item)]?"♥":"♡";f.setAttribute("aria-label","المفضلة");f.onclick=function(){if(favorites[key(item)])delete favorites[key(item)];else favorites[key(item)]=true;save();f.textContent=favorites[key(item)]?"♥":"♡";if(category==="fav"){render();$("search").focus();}};row.appendChild(b);row.appendChild(f);list.appendChild(row);});
    $("more").hidden=data.length<=limit;
  }
  function updateGroups(){var select=$("groups"),seen=Object.create(null),values=[];items.forEach(function(i){if(i.group&&(category==="all"||category===i.kind||category==="fav")&&!seen[i.group]){seen[i.group]=true;values.push(i.group);}});select.textContent="";var all=document.createElement("option");all.value="";all.textContent="كل التصنيفات";select.appendChild(all);values.sort().forEach(function(g){var o=document.createElement("option");o.value=g;o.textContent=g;select.appendChild(o);});select.value=group;}
  function closeForm(){$("form").hidden=true;$("add").focus();}
  $("add").onclick=function(){$("form").hidden=false;$("url").focus();};
  $("cancel").onclick=closeForm;
  $("import").onclick=function(){
    if(importing)return;
    var url=$("url").value.trim(),user=$("user").value,pass=$("pass").value,xhr;
    try{if(user)url=Catalog.xtream(url,user,pass);var u=new URL(url);if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error();}catch(e){$("status").textContent="رابط غير صالح.";closeForm();return;}
    closeForm();importing=true;$("status").textContent="جارٍ استيراد القائمة…";xhr=new XMLHttpRequest();
    function fail(){importing=false;$("status").textContent="تعذر الاتصال بالمزود. قد يحتاج المصدر إلى بوابة اتصال متوافقة مع التلفزيون.";}
    xhr.open("GET",url,true);xhr.timeout=120000;
    xhr.onprogress=function(e){if(e.loaded>64*1024*1024){xhr.abort();fail();}};
    xhr.onerror=fail;xhr.ontimeout=fail;
    xhr.onload=function(){importing=false;if(xhr.status<200||xhr.status>=300){fail();return;}try{var parsed=Catalog.parse(xhr.responseText,url);if(!Array.isArray(parsed)||!parsed.length)throw Error("Empty catalog");items=parsed;limit=60;group="";updateGroups();render();try{localStorage.setItem("tvpro.catalog",JSON.stringify(items));}catch(e){$("status").textContent+=" · القائمة كبيرة، قد تحتاج إعادة الاستيراد عند إعادة تشغيل التطبيق.";}}catch(e){$("status").textContent="تعذر قراءة القائمة.";}};try{xhr.send();}catch(e){fail();}
  };
  function closePlayer(){
    ++playToken;if(av){try{av.stop();}catch(e){}try{av.close();}catch(e){}av=null;}
    var v=$("video");v.onplaying=null;v.onerror=null;v.pause();v.removeAttribute("src");v.load();$("playback").hidden=true;current=null;$("error").textContent="";if(returnFocus&&document.documentElement.contains(returnFocus))returnFocus.focus();else $("search").focus();returnFocus=null;
  }
  function play(item){
    if(current)closePlayer();returnFocus=document.activeElement;var token=++playToken;current=item;paused=false;$("playback").hidden=false;$("playing").textContent=item.name;$("rewind").hidden=item.kind==="live";$("forward").hidden=item.kind==="live";$("error").textContent="جارٍ التشغيل…";$("back").focus();
    var v=$("video");v.hidden=false;$("av").hidden=true;
    if(window.webapis&&webapis.avplay){
      try{av=webapis.avplay;v.hidden=true;$("av").hidden=false;av.open(item.url);av.setDisplayRect(0,0,1920,990);av.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");av.setListener({onbufferingcomplete:function(){if(token===playToken)$("error").textContent="";},onerror:function(){if(token===playToken)$("error").textContent="تعذر تشغيل المصدر.";}});
        av.prepareAsync(function(){if(token===playToken&&current===item&&av){try{av.play();$("error").textContent="";}catch(e){$("error").textContent="تعذر بدء التشغيل.";}}},function(){if(token===playToken)$("error").textContent="تعذر تشغيل المصدر.";});return;
      }catch(e){try{if(av)av.close();}catch(ignore){}av=null;v.hidden=false;$("av").hidden=true;}
    }
    v.src=item.url;v.onplaying=function(){if(token===playToken)$("error").textContent="";};v.onerror=function(){if(token===playToken)$("error").textContent="تعذر تشغيل الترميز أو المصدر.";};try{var promise=v.play();if(promise&&promise.catch)promise.catch(function(){if(token===playToken)$("error").textContent="اضغط تشغيل للمحاولة.";});}catch(e){}
  }
  function seek(delta){if(!current||current.kind==="live")return;try{if(av){var duration=av.getDuration(),position=Math.max(0,av.getCurrentTime()+delta*1000);if(isFinite(duration)&&duration>0)position=Math.min(duration,position);av.seekTo(position);}else{var v=$("video");if(isFinite(v.duration))v.currentTime=Math.max(0,Math.min(v.duration,v.currentTime+delta));}}catch(e){}}
  $("rewind").onclick=function(){seek(-10);};$("forward").onclick=function(){seek(10);};
  $("back").onclick=closePlayer;$("pause").onclick=function(){try{if(av){if(paused)av.play();else av.pause();paused=!paused;}else if($("video").paused)$("video").play();else $("video").pause();}catch(e){}};
  $("nav").addEventListener("click",function(e){var kind=e.target.getAttribute("data-kind");if(kind){category=kind;limit=60;group="";updateGroups();[].forEach.call($("nav").children,function(b){b.className=b===e.target?"active":"";});render();}});
  $("search").oninput=function(){clearTimeout(searchTimer);searchTimer=setTimeout(function(){limit=60;render();},180);};$("groups").onchange=function(){group=this.value;limit=60;render();};$("more").onclick=function(){var previous=limit;limit+=60;render();var next=$("list").querySelectorAll("button.name")[previous];if(next)next.focus();};
  document.addEventListener("keydown",function(e){
    var code=e.keyCode,dir={37:[-1,0],38:[0,-1],39:[1,0],40:[0,1]}[code];
    if(code===10009||code===461||code===27){if(current){closePlayer();e.preventDefault();}else if(!$("form").hidden){closeForm();e.preventDefault();}return;}
    if(current&&(code===10252||code===415||code===19)){if(code===10252||(code===415&& (av?paused:$("video").paused))||(code===19&& !(av?paused:$("video").paused)))$("pause").click();e.preventDefault();return;}
    if(current&&(code===412||code===417)){seek(code===412?-10:10);e.preventDefault();return;}
    if(!dir||document.activeElement.tagName==="INPUT"||document.activeElement.tagName==="SELECT")return;
    var scope=current?$("playback"):!$("form").hidden?$("form"):document,target=document.activeElement,rect=target.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2,best=null,score=Infinity;
    [].forEach.call(scope.querySelectorAll("button,input,select"),function(el){if(el===target||el.disabled||!el.offsetWidth||!el.offsetHeight)return;var r=el.getBoundingClientRect(),dx=r.left+r.width/2-x,dy=r.top+r.height/2-y,forward=dx*dir[0]+dy*dir[1];if(forward<=0)return;var cross=Math.abs(dx*dir[1]+dy*dir[0]),s=forward+cross*3;if(s<score){best=el;score=s;}});
    if(best){best.focus();e.preventDefault();}
  });
  if(window.tizen&&tizen.tvinputdevice){["MediaPlayPause","MediaPlay","MediaPause","MediaRewind","MediaFastForward"].forEach(function(k){try{tizen.tvinputdevice.registerKey(k);}catch(e){}});}
  updateGroups();render();$("add").focus();
}());
