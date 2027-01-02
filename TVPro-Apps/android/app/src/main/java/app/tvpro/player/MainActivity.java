package app.tvpro.player;

import android.app.*;
import android.os.*;
import android.content.*;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.*;
import android.view.*;
import android.widget.*;
import androidx.media3.common.*;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;
import java.util.*;
import java.util.concurrent.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    final int BG=0xff0b1320, CARD=0xff1b2b3d, ACC=0xff62dfdb;
    final ExecutorService worker=Executors.newSingleThreadExecutor();
    final Handler ui=new Handler(Looper.getMainLooper());
    Runnable searchUpdate=()->{page=0;render();};
    final Catalog gateway=new Catalog();
    final ExecutorService playbackWorker=Executors.newSingleThreadExecutor();
    final Catalog playbackGateway=new Catalog();
    List<Catalog.Item> items=new ArrayList<>(),filtered=new ArrayList<>();
    Set<String> fav=new HashSet<>();
    String category="all",query=""; int page=0,request=0; boolean playing=false;
    ExoPlayer player; LinearLayout root,listing; TextView status; EditText search;
    int dp(float x){return (int)(x*getResources().getDisplayMetrics().density);}
    @Override public void onCreate(Bundle b){super.onCreate(b);fav=new HashSet<>(getPreferences(0).getStringSet("favorites",Collections.emptySet()));home();restore();}
    GradientDrawable shape(int color){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(14));return d;}
    Button button(String text,Runnable action){Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setTextColor(Color.WHITE);b.setBackground(shape(CARD));b.setFocusable(true);b.setPadding(dp(12),dp(6),dp(12),dp(6));b.setOnFocusChangeListener((v,f)->{b.setBackground(shape(f?ACC:CARD));b.setTextColor(f?BG:Color.WHITE);});b.setOnClickListener(v->action.run());return b;}
    TextView label(String text,int size){TextView t=new TextView(this);t.setText(text);t.setTextColor(Color.WHITE);t.setTextSize(size);t.setPadding(dp(6),dp(6),dp(6),dp(6));return t;}
    void home(){release();playing=false;root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(BG);root.setPadding(dp(16),dp(12),dp(16),dp(12));setContentView(root);
        LinearLayout header=new LinearLayout(this);TextView title=label("▶  TV Pro",26);title.setTextColor(ACC);header.addView(title,new LinearLayout.LayoutParams(0,-2,1));header.addView(button("إضافة اشتراك +",this::add));root.addView(header);
        HorizontalScrollView navScroll=new HorizontalScrollView(this);LinearLayout nav=new LinearLayout(this);
        String[] names={"الكل","مباشر","أفلام","مسلسلات","المفضلة"}, ids={"all","live","movie","series","fav"};
        for(int i=0;i<ids.length;i++){final String id=ids[i];Button b=button(names[i],()->{category=id;page=0;render();});nav.addView(b);}
        navScroll.addView(nav);root.addView(navScroll);
        search=new EditText(this);search.setSingleLine(true);search.setHint("ابحث في مكتبتك");search.setTextColor(Color.WHITE);search.setHintTextColor(0xff91a4b7);search.setText(query);root.addView(search);
        search.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int st,int before,int count){query=s.toString();ui.removeCallbacks(searchUpdate);ui.postDelayed(searchUpdate,180);}public void afterTextChanged(Editable e){}});
        status=label("",14);root.addView(status);ScrollView scroll=new ScrollView(this);listing=new LinearLayout(this);listing.setOrientation(1);scroll.addView(listing);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));render();
    }
    void restore(){String base=getPreferences(0).getString("base","");if(base.isEmpty())return;worker.execute(()->{try(FileInputStream in=new android.util.AtomicFile(new File(getFilesDir(),"playlist.m3u")).openRead()){ByteArrayOutputStream buf=new ByteArrayOutputStream();byte[] tmp=new byte[8192];int n;while((n=in.read(tmp))>0)buf.write(tmp,0,n);List<Catalog.Item> result=Catalog.parse(buf.toString("UTF-8"),base);runOnUiThread(()->{items=result;if(!playing)render();});}catch(Exception ignored){}});}
    EditText field(String hint,boolean password){EditText e=new EditText(this);e.setHint(hint);e.setSingleLine(true);if(password)e.setInputType(129);return e;}
    void add(){LinearLayout box=new LinearLayout(this);box.setOrientation(1);box.setPadding(dp(20),0,dp(20),0);
        EditText url=field("رابط M3U أو عنوان سيرفر Xtream",false),user=field("اسم المستخدم (Xtream)",false),pass=field("كلمة المرور (Xtream)",true);box.addView(url);box.addView(user);box.addView(pass);
        new AlertDialog.Builder(this).setTitle("إضافة اشتراك").setView(box).setNegativeButton("إلغاء",null).setPositiveButton("استيراد",(d,w)->{String u=url.getText().toString().trim(),n=user.getText().toString(),p=pass.getText().toString();if(u.isEmpty())return;status.setText("جارٍ تحميل القائمة…");worker.execute(()->{try{String src=n.isEmpty()?u:Catalog.source(u,n,p);String raw=gateway.download(src);List<Catalog.Item> result=Catalog.parse(raw,src);if(result.isEmpty())throw new IOException("Empty playlist");android.util.AtomicFile cache=new android.util.AtomicFile(new File(getFilesDir(),"playlist.m3u"));FileOutputStream out=cache.startWrite();try{out.write(raw.getBytes(StandardCharsets.UTF_8));cache.finishWrite(out);}catch(Exception failure){cache.failWrite(out);throw failure;}getPreferences(0).edit().putString("base",src).apply();runOnUiThread(()->{items=result;page=0;if(!playing)render();});}catch(Exception e){runOnUiThread(()->{if(!playing)status.setText("تعذر استيراد القائمة. تحقق من الرابط والمزود.");});}});}).show();
    }
    String id(Catalog.Item i){return UUID.nameUUIDFromBytes(i.url().getBytes(StandardCharsets.UTF_8)).toString();}
    void render(){listing.removeAllViews();filtered.clear();String q=query.toLowerCase(Locale.ROOT);
        for(Catalog.Item i:items)if((category.equals("all")||category.equals(i.kind())||category.equals("fav")&&fav.contains(id(i)))&&(i.name()+" "+i.group()).toLowerCase(Locale.ROOT).contains(q))filtered.add(i);
        status.setText(items.isEmpty()?"أضف رابط M3U أو بيانات Xtream للبدء":filtered.size()+" عنوان");
        int end=Math.min(filtered.size(),(page+1)*60);
        int cols=Math.max(2,Math.min(5,getResources().getConfiguration().screenWidthDp/190));
        LinearLayout rowGroup=null;
        for(int j=page*60;j<end;j++){Catalog.Item i=filtered.get(j);if((j-page*60)%cols==0){rowGroup=new LinearLayout(this);listing.addView(rowGroup);}
            LinearLayout row=new LinearLayout(this);row.setOrientation(1);row.setPadding(dp(6),dp(6),dp(6),dp(6));
            String icon=i.kind().equals("live")?"▣":i.kind().equals("movie")?"▶":"▤";
            Button play=button(icon+"\n"+i.name()+"\n"+i.group(),()->play(i));play.setMaxLines(4);play.setTextSize(16);row.addView(play,new LinearLayout.LayoutParams(-1,dp(i.kind().equals("live")?108:154)));Button heart=button(fav.contains(id(i))?"♥":"♡",()->{String k=id(i);if(!fav.add(k))fav.remove(k);getPreferences(0).edit().putStringSet("favorites",new HashSet<>(fav)).apply();render();});row.addView(heart,new LinearLayout.LayoutParams(-1,dp(42)));rowGroup.addView(row,new LinearLayout.LayoutParams(0,-2,1));}
        LinearLayout paging=new LinearLayout(this);if(page>0)paging.addView(button("السابق",()->{page--;render();}));if(end<filtered.size())paging.addView(button("التالي",()->{page++;render();}));listing.addView(paging);
    }
    void play(Catalog.Item item){ui.removeCallbacks(searchUpdate);release();playing=true;int generation=++request;getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);LinearLayout layout=new LinearLayout(this);layout.setOrientation(1);layout.setBackgroundColor(Color.BLACK);setContentView(layout);LinearLayout bar=new LinearLayout(this);bar.addView(button("رجوع",this::home));bar.addView(label(item.name(),18),new LinearLayout.LayoutParams(0,-2,1));layout.addView(bar);PlayerView pv=new PlayerView(this);layout.addView(pv,new LinearLayout.LayoutParams(-1,0,1));TextView info=label("جارٍ التشغيل…",14);layout.addView(info);
        player=new ExoPlayer.Builder(this).build();pv.setPlayer(player);pv.setUseController(true);pv.requestFocus(); 
        boolean direct=item.url().startsWith("https://");openStream(item,pv,info,generation,direct,false);
    }
    void openStream(Catalog.Item item,PlayerView pv,TextView info,int generation,boolean direct,boolean fallback){
        playbackWorker.execute(()->{try{String kind=item.url().toLowerCase(Locale.ROOT).contains(".m3u8")?"hls":"auto";String url=direct?item.url():playbackGateway.ticket(item.url(),kind);
            runOnUiThread(()->{if(request!=generation||player==null)return;MediaItem.Builder media=new MediaItem.Builder().setUri(url);if(kind.equals("hls"))media.setMimeType(MimeTypes.APPLICATION_M3U8);
                Player.Listener listener=new Player.Listener(){@Override public void onPlaybackStateChanged(int state){if(state==Player.STATE_READY)info.setText("تشغيل · "+player.getVideoSize().width+" × "+player.getVideoSize().height);}
                    @Override public void onPlayerError(PlaybackException error){if(request!=generation||player==null)return;player.removeListener(this);if(direct&&!fallback)openStream(item,pv,info,generation,false,true);else info.setText("تعذر تشغيل المصدر. جرّب مصدرًا آخر.");}};
                player.addListener(listener);player.setMediaItem(media.build());player.prepare();player.play();});
        }catch(Exception e){runOnUiThread(()->{if(request==generation)info.setText("تعذر الاتصال ببوابة التشغيل.");});}});
    }
    void release(){request++;if(player!=null){player.release();player=null;}getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);}
    @Override public void onBackPressed(){if(playing)home();else super.onBackPressed();}
    @Override protected void onStop(){super.onStop();if(player!=null)player.pause();}
    @Override protected void onDestroy(){release();worker.shutdownNow();playbackWorker.shutdownNow();ui.removeCallbacksAndMessages(null);super.onDestroy();}
}
